/* revolver2/stage.js — сцена режиму «Револьвер»: темна кімната, стіл, лампа, один або два револьвери. Чистий WebGL2, без three.js.
   Правил гри й темпу сцена не знає: гра (rev2.js) крутить барабан, сідає патрони, тисне спуск, а сцена малює й сама доводить решту
   (віддача, патрон іде вперед крізь камору й ствол, дим, лампа гойдається від пострілу).
     const S = await createStage({ canvas, guns: 1|2, base, ver, onProgress });  await S.ready;  await S.warm();
     S.frame(dt)                       — один крок і один кадр; true, якщо намальовано (у спокої — 30 разів на секунду)
     S.camera(name, seconds, k)        — intro | load | main;   S.light(name, seconds) — off | on
     S.gun(k): spin(рад) crane(0…1) hammer(0…1) trigger(0…1) round(i, є чи нема) seat(i, 0…1) fire(i) anchor(i, out) reset() kick (зброю саме підкидає)
     S.setGuns(n)   S.resize()   S.stats   S.busy   S.lost   S.dispose()
   Дві платформи — дві половини одного полотна (поруч, а у вікні, вищому за ширину, — одна над одною): та сама кімната, той самий рушій. */

const Q = new URL(import.meta.url).search;
const MAXPX = 2.6e6;                       // більше пікселів не малюємо: на 4К полотно розтягне браузер
const RB = 8, NB = 14;                     // кістки: 0–7 частини зброї, 8–13 патрони
const PART = { FRAME: 0, CRANE: 1, CYL: 2, STAR: 3, HAMMER: 4, TRIGGER: 5, STAND: 6 };
const UNIT = { uEnv: 0, uShad: 1, uDep: 2, uSoft: 3, uCol: 4, uOrm: 5, uNrm: 6, uTabC: 7, uTabN: 8, uBack: 9, uFx: 10, uNoise: 11, uSpun: 12 };
const { PI, sin, cos, min, max, abs, sqrt, exp, hypot, floor } = Math, D2R = PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), mix = (a, b, k) => a + (b - a) * k, smooth = t => (t = clamp(t, 0, 1), t * t * t * (t * (t * 6 - 15) + 10)), outCubic = t => 1 - (1 - clamp(t, 0, 1)) ** 3;

// ── камери: точка, куди дивимось; азимут і нахил, градуси; відстань; що має влізти (пів-ширина, пів-висота, см); зсув кадру; фокус ──
const CAMS = {   // sx: зсув картинки ліворуч (−) чи праворуч у частках пів-кадру
  intro: { at: [2.5, 10, 0], az: 40, el: 7, d: 84, w: 39, h: 28, sx: 0, sy: 0, f: 84 },
  load: { at: [-.6, -1.6, -3.2], az: 30, el: 24, d: 25, w: 9.5, h: 6.6, sx: .08, sy: 0, f: 24 },
  main: { at: [.4, -.3, .2], az: 35, el: 18, d: 23, w: 8.4, h: 6.1, sx: .10, sy: 0, f: 23 },
};
// два револьвери поруч: половина екрана вузька, тож дуло може виходити за край; зброя трохи вище й правіше
const CAMS2 = { load: { w: 7.4, h: 6.6, sx: .08 }, main: { w: 6.9, h: 6.1, sx: .12, sy: .08 } };
const PK = 11, pose = c => Float32Array.of(...c.at, c.az * D2R, c.el * D2R, c.d, c.w, c.h, -c.sx, -c.sy, c.f);
// ── світло: лампа, відблиски кімнати, розсіяне, фон, експозиція, серпанок, холодний контур ──
const LIGHTS = { off: [0, .02, .02, .02, 1, 0, 0], on: [1, 1, 1, 1, 1, 1, 1] };
const LK = 7;

export async function createStage({ canvas, guns = 1, base = '/assets/revolver2/', ver = Q, onProgress, set = 'a', assets }) {
  const [G, { SRC }] = await Promise.all([import('./gl.js' + Q), import('./shaders.js' + Q)]);
  const { mul, rotX, rotZ, compose, look, persp } = G;
  let gl, P, PR, T, A = null, lost = false, dead = false, warmed = false;
  const url = n => (assets && assets[n]) || base + n + ver, tell = p => { if (onProgress) onProgress(p); };

  // ══ дані з мережі: усе одразу, поки збираються шейдери ══
  let got = 0; const step = async p => { const r = await p; tell(++got / 9); return r; };
  const take = u => { const E = globalThis.__rev2files, k = new URL(u, location.href).href, p = E && E.get(k); if (p) E.delete(k); return p ? p.then(r => (r.ok ? r : fetch(u)), () => fetch(u)) : fetch(u); };      // файл, який host.js уже везе
  const file = n => step(take(url(n)).then(r => { if (!r.ok) throw new Error(r.status + ' ' + n); mark('↓' + n); return r; }));
  const load = async () => {
    const [gun, info, scene, env, back, tabC, tabN, fx] = await Promise.all([file('gun.glb').then(r => r.arrayBuffer()), file('gun.json').then(r => r.json()), file('stage_' + set + '.json').then(r => r.json()),
      ...['env_' + set, 'back_' + set, 'table_c', 'table_n', 'fx'].map(n => file(n + '.webp').then(r => r.blob()).then(G.bitmap))]);
    mark('мережа'); const M = G.glb(gun); mark('glb'); const maps = await Promise.all(M.mats.map(async m => ({ ...m, map: m.map && await G.bitmap(m.map), orm: m.orm && await G.bitmap(m.orm), nrm: m.nrm && await G.bitmap(m.nrm) })));
    mark('картинки'); await Promise.all(maps.map(async m => { if (m.map) m.sm = await Promise.all([G.small(m.map, 128), G.small(m.orm || m.map, 128)]); }));   // для розмитого барабана
    return { M, maps, info, scene, env, back, tabC, tabN, fx };
  };

  // ══ стан: револьвери, види, світло ══
  const mkGun = k => ({ k, spin: 0, drawn: 0, str: 0, veil: 0, crane: 0, ham: 0, trig: 0, ch: Array.from({ length: 6 }, (_, i) => ({ i, st: 0, seat: 1, t: 0, m: new Float32Array(16) })),   // st: 0 — порожньо, 1 — патрон у каморі, 2 — летить уперед (t — скільки вже)
    rec: 0, fl: 1e3, smoke: 0, shake: 0, m: new Float32Array(16), cr: new Float32Array(16), cyl: new Float32Array(16), sm: 0, arc: 0, out: false, dirty: true, nR: 0 });
  let N = guns; const W = [mkGun(0), mkGun(1)], posed = name => { const a = CAMS[name] || CAMS.main, b = N > 1 && CAMS2[name]; return pose(b ? { ...a, ...b } : a); };
  const views = [0, 1].map(k => ({ k, from: pose(CAMS.main), to: pose(CAMS.main), cur: pose(CAMS.main), t: 1, d: 1, name: 'main', vp: new Float32Array(16), eye: [0, 0, 0], R: [0, 0, 0], U: [0, 0, 0], F: [0, 0, 0], tx: 1, ty: 1, x: 0, y: 0, w: 1, h: 1 }));
  const L = { from: Float32Array.from(LIGHTS.off), to: Float32Array.from(LIGHTS.off), cur: Float32Array.from(LIGHTS.off), t: 1, d: 1, name: 'off' };
  const lamp = { a: 0, va: 0, b: 0, vb: 0, sway: new Float32Array(16), p: [0, 0, 0], ax: [0, -1, 0] };
  let ready = false, rdy = null, time = 0, pend = 0, lastDraw = -1e9, moved = 1, dip = 0, cssW = 1, cssH = 1, scale = 1, SET = null, info = null, TY = -12.3;
  const stats = { calls: 0, tris: 0, gpu: 0, cpu: 0, parts: null, drawn: 0, skipped: 0, late: 0, px: 0, log: null, marks: [], prog: null };
  const T0 = performance.now(), mark = n => stats.marks.push(n + ' ' + Math.round(performance.now() - T0));

  const cv = canvas;
  const onLost = e => { e.preventDefault(); lost = true; api.lost = true; };
  const onBack = async () => { if (dead) return; try { const D = load(); D.catch(() => {}); begin(); await build(await D); lost = false; api.lost = false; moved = 1; } catch (e) { console.warn('[rev2] не відновилось', e); } };
  cv.addEventListener('webglcontextlost', onLost); cv.addEventListener('webglcontextrestored', onBack);

  // ══ побудова: шейдери, текстури, геометрія ══
  function begin() {   // шейдери віддаємо драйверу одразу, поки йде мережа: він збирає їх у своїх потоках
    gl = gl || G.context(cv); P = new G.Programs(gl, UNIT, { Scene: 0, Gun: 1 }); T = new G.Timer(gl); PR = {}; for (const n in SRC) PR[n] = P.add(n, SRC[n][0], SRC[n][1]); gl.flush(); mark('шейдери пішли'); rdy = P.ready(); rdy.catch(() => {});
  }
  async function build(D) {   // малими порціями: між ними сторінка малює свої кадри
    mark('файли є'); info = D.info; SET = D.scene; TY = info.grip ? info.grip.low[1] : -12.3; const X = A = {}; ready = false;
    gl.disable(gl.DITHER);
    const soon = async () => { await G.soon(); if (dead) throw new Error('закрито'); }, tx = (u, o) => G.texture(gl, UNIT[u], o), ta = (u, o) => G.textureA(gl, UNIT[u], o, soon);
    A.env = G.envCube(gl, UNIT.uEnv, G.pixels(D.env), D.env.width); A.back = tx('uBack', { img: D.back }); await soon();
    A.tabC = await ta('uTabC', { img: D.tabC, fmt: 'srgb', wrap: true, mips: true, aniso: 8 }); A.tabN = await ta('uTabN', { img: D.tabN, wrap: true, mips: true, aniso: 4 });
    A.fx = tx('uFx', { img: D.fx, mips: true }); A.noise = tx('uNoise', { w: 128, h: 128, data: noise(128), fmt: 'r8', wrap: true, mips: true }); await soon();
    A.dep = G.texture(gl, UNIT.uDep, { w: 2048, h: 1024, fmt: 'depth', near: true }); gl.activeTexture(gl.TEXTURE0 + UNIT.uShad); gl.bindTexture(gl.TEXTURE_2D, A.dep.t);
    A.smp = gl.createSampler(); for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.samplerParameteri(A.smp, k, v);
    gl.bindSampler(UNIT.uShad, A.smp); A.fDep = G.target(gl, [], A.dep);
    A.softT = tx('uSoft', { w: 512, h: 192, fmt: 'rg8' }); A.fSoft = G.target(gl, [A.softT]);
    for (const m of D.maps) if (m.map) { m.tCol = await ta('uCol', { img: m.map, fmt: 'srgb', mips: true, aniso: 8 }); m.tOrm = await ta('uOrm', { img: m.orm, mips: true, aniso: 4 }); m.tNrm = await ta('uNrm', { img: m.nrm, mips: true, aniso: 4 }); }
    mark('текстури'); A.mats = D.maps; const runs = geometry(D.M); await soon(); await spinner(runs.filter(r => r.part === 'CYL' || r.part === 'STAR'), runs.filter(r => r.part === 'ROUND'), soon); solids(); A.none = gl.createVertexArray(); await soon(); mark('геометрія'); stats.parts = { gun: A.rGun.reduce((a, r) => a + r.n / 3, 0), round: A.rRound[0].n / 3, head: A.rHead.n / 3, shadow: A.lGun.n / 3, spin: A.spinV.n / 3, lamp: A.lampV.n / 3 };
    A.scene = [0, 1].map(() => ubo(192)); A.gunU = [0, 1].map(() => ubo(RX + NB * 16)); A.fxB = G.buffer(gl, 96 * 48, gl.DYNAMIC_DRAW); A.fxV = gl.createVertexArray(); gl.bindVertexArray(A.fxV); gl.bindBuffer(gl.ARRAY_BUFFER, A.fxB);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null);
    await rdy; mark('шейдери готові'); stats.prog = P.all.map(p => p.name + ' ' + p.t).join(', '); if (X !== A || dead) throw new Error('закрито');
    constants(); ready = true; for (const g of W) g.dirty = true;
  }
  function ubo(n) { const b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, n * 4, gl.DYNAMIC_DRAW); return { b, d: new Float32Array(n) }; }
  function noise(n) {   // безшовний м'який шум для серпанку
    const o = new Uint8Array(n * n), r = Array.from({ length: 4 }, (_, k) => { const m = 4 << k; return Float32Array.from({ length: m * m }, (_, i) => { const x = sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - floor(x); }); });
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0, a = .5; for (let k = 0; k < 4; k++) { const m = 4 << k, fx = x / n * m, fy = y / n * m, ix = floor(fx), iy = floor(fy), u = fx - ix, w = fy - iy, s = u * u * (3 - 2 * u), t = w * w * (3 - 2 * w), g = (i, j) => r[k][((iy + j) % m) * m + (ix + i) % m]; v += a * mix(mix(g(0, 0), g(1, 0), s), mix(g(0, 1), g(1, 1), s), t); a *= .5; } o[y * n + x] = clamp(v / .9375, 0, 1) * 255; }
    return o;
  }

  // усі частини зброї — один буфер; положення одразу в осях револьвера, рух — матрицями-«кістками»
  function geometry(M) {
    const V = [], runs = [], lite = []; let nv = 0, ni = 0; M.nodes.STAND = { name: 'STAND', world: G.trs([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]), parent: null, prims: [stand(A.mats.length)] }; A.mats.push({ col: [.007, .007, .0075, 1], metal: 0, rough: .58, ao: .32, nscale: 1 });
    const add = (node, bone) => node.prims.forEach(p => { const n = p.idx ? p.idx.length : p.pos.length / 3; V.push([p, bone, node.world]); runs.push({ part: node.part, mat: p.mat, first: ni, n, v0: nv, p, bone, w: node.world }); nv += p.pos.length / 3; ni += n; });
    const known = n => { for (let d = n; d; d = M.nodes[d.parent]) { const k = (d.name || '').replace(/_.*$/, ''); if (k in PART || k === 'ROUND' || k === 'CASE') return k; } return null; };
    const all = Object.values(M.nodes).filter(n => n.prims.length); all.forEach(n => { n.part = known(n); });
    for (const n of all.filter(n => n.part in PART).sort((a, b) => a.prims[0].mat - b.prims[0].mat)) add(n, PART[n.part]);
    for (const n of all.filter(n => n.part === 'ROUND')) add(n, 0);
    for (const r of runs) { r.l0 = ni; r.ln = r.p.lite ? r.p.lite.length : r.n; ni += r.ln; }   // полегшені трикутники тих самих вершин — для тіні
    for (const r of runs) if (r.part === 'ROUND' && r.p.idx) { const I = r.p.idx, P = r.p.pos, m = r.w, X = i => m[0] * P[i * 3] + m[4] * P[i * 3 + 1] + m[8] * P[i * 3 + 2] + m[12]; r.H = []; for (let t = 0; t < I.length; t += 3) if (max(X(I[t]), X(I[t + 1]), X(I[t + 2])) < .6) r.H.push(I[t], I[t + 1], I[t + 2]); r.h0 = ni; ni += r.H.length; }   // самі денця: патрон у каморі далі не видно
    // шток екстрактора стирчить з барабана вперед (вікно під стволом): розмита заміна барабана його не має, тож малюємо його завжди — інакше під час прокруту він зникав
    const FX = (info.cylX ? info.cylX[1] : 5) + .05;
    for (const r of runs) if (r.part === 'CYL' || r.part === 'STAR') { const I = r.p.idx, P = r.p.pos, m = r.w, X = i => m[0] * P[i * 3] + m[4] * P[i * 3 + 1] + m[8] * P[i * 3 + 2] + m[12], F = [], c = I ? I.length : P.length / 3; for (let t = 0; t < c; t += 3) { const q = I ? [I[t], I[t + 1], I[t + 2]] : [t, t + 1, t + 2]; if (max(X(q[0]), X(q[1]), X(q[2])) > FX) F.push(...q); } if (F.length) { r.F = F; r.f0 = ni; ni += F.length; } }
    const buf = new ArrayBuffer(nv * 24), f = new Float32Array(buf), s = new Int16Array(buf), b = new Uint8Array(buf), u = new Uint16Array(buf), idx = new Uint32Array(ni); let o = 0, w = 0;
    V.forEach(([p, bone, m], r) => {
      const v0 = o, n = p.pos.length / 3, sx = hypot(m[0], m[1], m[2]) || 1;
      for (let i = 0; i < n; i++, o++) {
        const x = p.pos[i * 3], y = p.pos[i * 3 + 1], z = p.pos[i * 3 + 2], a = p.nrm[i * 3], c = p.nrm[i * 3 + 1], d = p.nrm[i * 3 + 2]; let nx = (m[0] * a + m[4] * c + m[8] * d) / sx, ny = (m[1] * a + m[5] * c + m[9] * d) / sx, nz = (m[2] * a + m[6] * c + m[10] * d) / sx; const l = 32767 / (hypot(nx, ny, nz) || 1);
        f[o * 6] = m[0] * x + m[4] * y + m[8] * z + m[12]; f[o * 6 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; f[o * 6 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        s[o * 12 + 6] = nx * l; s[o * 12 + 7] = ny * l; s[o * 12 + 8] = nz * l; b[o * 24 + 18] = bone; if (p.uv) { u[o * 12 + 10] = clamp(p.uv[i * 2], 0, 1) * 65535; u[o * 12 + 11] = clamp(p.uv[i * 2 + 1], 0, 1) * 65535; }
      }
      if (p.idx) for (let i = 0; i < p.idx.length; i++) idx[w++] = p.idx[i] + v0; else for (let i = 0; i < n; i++) idx[w++] = v0 + i;
    });
    for (const r of runs) { const L = r.p.lite || r.p.idx; for (let i = 0; i < r.ln; i++) idx[w++] = (L ? L[i] : i) + r.v0; }
    for (const r of runs) if (r.H) for (const i of r.H) idx[w++] = i + r.v0;
    for (const r of runs) if (r.F) for (const i of r.F) idx[w++] = i + r.v0;
    A.gunV = gl.createVertexArray(); gl.bindVertexArray(A.gunV); G.buffer(gl, buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.SHORT, true, 24, 12); gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_BYTE, 24, 18); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, 24, 20);
    G.buffer(gl, idx, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null);
    const still = r => r.part !== 'CYL' && r.part !== 'STAR', pack = sel => { const o = []; for (const r of runs.filter(sel)) { const q = o[o.length - 1]; if (q && q.mat === r.mat && q.first + q.n === r.first) q.n += r.n; else o.push({ mat: r.mat, first: r.first, n: r.n }); } return o; };
    A.rGun = pack(r => r.part in PART); A.rRest = pack(r => r.part in PART && still(r)); for (const r of runs) if (r.F) A.rRest.push({ mat: r.mat, first: r.f0, n: r.F.length });   // rRest — усе, крім барабана: коли він розмитий, чіткого не малюємо
     A.rRound = pack(r => r.part === 'ROUND'); const lr = k => { const q = runs.filter(r => k ? r.part === k : r.part in PART); return { first: q[0].l0, n: q.reduce((s, r) => s + r.ln, 0) }; }; A.lGun = lr(); A.lRound = lr('ROUND'); const hr = runs.filter(r => r.H); A.rHead = hr.length === 1 && A.rRound.length === 1 ? { first: hr[0].h0, n: hr[0].H.length } : A.rRound[0];
    return runs;
  }

  // точіння з профілю: список [радіус, висота] навколо вертикалі; put(точка, нормаль)
  function lathe(prof, cx, cz, seg, put) {
    const D = prof.slice(1).map(([r, y], j) => { const [r0, y0] = prof[j], l = hypot(y0 - y, r - r0) || 1; return [(y0 - y) / l, (r - r0) / l]; }), nrm = (j, k) => { const a = D[j], b = D[k]; if (!b || a[0] * b[0] + a[1] * b[1] < .55) return a; const x = a[0] + b[0], y = a[1] + b[1], l = hypot(x, y); return [x / l, y / l]; };   // пологі злами — гладкі
    for (let j = 0; j + 1 < prof.length; j++) {
      const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], n0 = nrm(j, j - 1), n1 = nrm(j, j + 1), at = (r, y, t, n) => put([cx + r * cos(t), y, cz + r * sin(t)], [n[0] * cos(t), n[1], n[0] * sin(t)]);
      for (let i = 0; i < seg; i++) { const a = i / seg * 2 * PI, b = (i + 1) / seg * 2 * PI; if (r0 > 0) { at(r0, y0, a, n0); at(r0, y0, b, n0); at(r1, y1, b, n1); } if (r1 > 0) { at(r0, y0, a, n0); at(r1, y1, b, n1); at(r1, y1, a, n1); } }
    }
  }
  // підставка: тонкий стрижень і вилка під стволом; іде разом зі зброєю (той самий шейдер, той самий буфер, своя тінь)
  function stand(mat) {
    const pos = [], nrm = [], put = (p, n) => { pos.push(...p); nrm.push(...n); }, [x, yb] = info.rest || [13, -.9], tr = .16, R = .86 + tr, cy = yb + .86, yr = cy - R - tr * .4;
    lathe([[.17, yr], [.17, TY + 1.1], [.21, TY + .80], [.34, TY + .60], [.62, TY + .50], [1.3, TY + .43], [1.75, TY + .38], [1.96, TY + .29], [2.04, TY + .17], [2.05, TY + .06], [2.0, TY]], x, 0, 36, put); lathe([[0, yr + .30], [.27, yr + .24], [.31, yr + .08], [.31, yr - .30], [.25, yr - .42], [.17, yr - .44]], x, 0, 14, put);
    const N = 18, A0 = 112 * D2R, q = (i, j) => { const t = (i / N * 2 - 1) * A0, f = j / 8 * 2 * PI, e = i < 0 || i > N ? 0 : 1, k = sqrt(max(0, 1 - (max(0, abs(i - N / 2) - N / 2 + 1)) ** 2 * .75)), rx = cos(f), rr = sin(f), d = R + rr * tr * k * e; put([x + rx * tr * k * e, cy - cos(t) * d, sin(t) * d], [rx, -cos(t) * rr, sin(t) * rr]); };
    for (let i = 0; i < N; i++) for (let j = 0; j < 8; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) q(i + a, j + b);
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: null, idx: null, lite: null, mat };
  }
  function pool(n) {   // вершини без індексів, 28 байтів: місце, нормаль, колір і затінення, метал/шорсткість/світіння/вид
    const b = new ArrayBuffer(n * 28), f = new Float32Array(b), s = new Int16Array(b), u = new Uint8Array(b); let i = 0;
    return { put(x, y, z, a, c, d, r, g, l, o, m, h, e, k) { const p = i * 7, q = i * 28; f[p] = x; f[p + 1] = y; f[p + 2] = z; s[p * 2 + 6] = a * 32767; s[p * 2 + 7] = c * 32767; s[p * 2 + 8] = d * 32767; u[q + 20] = r * 255; u[q + 21] = g * 255; u[q + 22] = l * 255; u[q + 23] = o * 255; u[q + 24] = m * 255; u[q + 25] = h * 255; u[q + 26] = e * 255; u[q + 27] = k; i++; },
      cut(k) { i = k; }, get n() { return i; },
      done() { const o = { n: i, v: gl.createVertexArray() }; gl.bindVertexArray(o.v); G.buffer(gl, new Uint8Array(b, 0, i * 28)); [[0, 3, gl.FLOAT, false, 0], [1, 3, gl.SHORT, true, 12], [2, 4, gl.UNSIGNED_BYTE, true, 20], [3, 4, gl.UNSIGNED_BYTE, true, 24]].forEach(([j, c, t, r, at]) => { gl.enableVertexAttribArray(j); gl.vertexAttribPointer(j, c, t, r, 28, at); }); gl.bindVertexArray(null); return o; } };
  }
  // лампа над столом: дріт, патрон, емальований плафон (ззовні темний, усередині світиться), жарівка
  function solids() {
    const v = pool(9000), S = SET.lamp, [x, y, z] = S.at, sh = S.shade || [12, 9], add = (prof, c, m, seg = 40) => lathe(prof, x, z, seg, (p, n) => v.put(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], c[3], m[0], m[1], m[2], m[3]));
    add([[.55, y + 60], [.55, y + sh[1] + 3]], [.16, .16, .17, 1], [0, .7, 0, 1], 8); add([[0, y + sh[1] + 3.2], [1.9, y + sh[1] + 3], [2.1, y + sh[1] + 2.4], [2.1, y + sh[1]], [2.6, y + sh[1] - .3]], [.42, .40, .36, 1], [1, .42, 0, 1]);
    add([[2.4, y + sh[1]], [4.4, y + sh[1] - .5], [sh[0] * .62, y + sh[1] * .62], [sh[0] * .93, y + 1.2], [sh[0], y + .25], [sh[0] + .25, y]], S.enamel || [.13, .19, .17, 1], [0, .28, 0, 1], 64);
    [[[sh[0] + .25, y], [sh[0] - .15, y - .05], .16], [[sh[0] - .15, y - .05], [sh[0] * .9, y + 1.1], .20], [[sh[0] * .9, y + 1.1], [sh[0] * .58, y + sh[1] * .58], .27], [[sh[0] * .58, y + sh[1] * .58], [3.6, y + sh[1] - 1.2], .38], [[3.6, y + sh[1] - 1.2], [0, y + sh[1] - 1], .45]].forEach(([a, b, e]) => add([a, b], [.9, .88, .8, 1], [0, .5, e, 1], 64));
    const B = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * PI; B.push([2.7 * sin(a) + .001, y + 3.4 + 3 * cos(a)]); } add(B, [1, 1, 1, 1], [0, .5, 1, 1], 24);
    A.lampV = v.done();
  }
  // барабан у русі: тіло обертання (профіль знято з моделі) і карта сталі «кут 60° × рядок»; рядки 0–47 — торець за радіусом, 48–95 — бік уздовж осі
  // рахуємо порціями по 5 мс: режим гріється, коли на картку навели мишку, — сайт у цей час не має завмирати
  async function spinner(cyl, rounds, soon) {
    let t0 = performance.now(); const rest = async () => { await soon(); t0 = performance.now(); };
    const TW = 64, ROWS = 96, HR = info.headR, R0 = info.cylR, [X0, X1] = info.cylX, K = 6 / PI * 32, sum = new Float32Array(TW * ROWS * 11), best = new Float32Array(TW * ROWS).fill(-99), prof = new Float32Array(48).fill(0), px = [0, 0, 0, 0, 0, 0];
    const tex = (S, u, w) => { const q = (min(127, floor(w * 128)) * 128 + min(127, floor(u * 128))) * 4, k = S[0], h = S[1]; px[0] = (k[q] / 255) ** 2.2; px[1] = (k[q + 1] / 255) ** 2.2; px[2] = (k[q + 2] / 255) ** 2.2; px[3] = h[q] / 255; px[4] = h[q + 2] / 255; px[5] = max(.12, h[q + 1] / 255); };
    for (const r of cyl) {   // сіємо поверхню точками й складаємо шість однакових третин кола в одну
      const p = r.p, I = p.idx, m = A.mats[p.mat], S = m.sm, w = r.w, sc = 1 / (hypot(w[0], w[1], w[2]) || 1), P = p.pos, Q = p.nrm, U = p.uv;
      for (let t = 0; t < I.length; t += 3) {
        if (performance.now() - t0 > 5) await rest();
        const a = I[t], b = I[t + 1], c = I[t + 2], A3 = a * 3, B3 = b * 3, C3 = c * 3, nx0 = (Q[A3] + Q[B3] + Q[C3]) / 3; if (nx0 * w[0] * sc > .6) continue;   // передній торець не видно
        const s = hypot(w[0], w[1], w[2]), L = max(hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), hypot(P[c * 3] - P[b * 3], P[c * 3 + 1] - P[b * 3 + 1], P[c * 3 + 2] - P[b * 3 + 2]), hypot(P[a * 3] - P[c * 3], P[a * 3 + 1] - P[c * 3 + 1], P[a * 3 + 2] - P[c * 3 + 2])) * s, N = min(60, max(1, Math.ceil(L / .055)));
        for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) {
          const e = i / N, f = j / N, g = 1 - e - f, qx = P[A3] * e + P[B3] * f + P[C3] * g, qy = P[A3 + 1] * e + P[B3 + 1] * f + P[C3 + 1] * g, qz = P[A3 + 2] * e + P[B3 + 2] * f + P[C3 + 2] * g, x = w[0] * qx + w[4] * qy + w[8] * qz + w[12], y = w[1] * qx + w[5] * qy + w[9] * qz + w[13], z = w[2] * qx + w[6] * qy + w[10] * qz + w[14], rad = hypot(y, z);
          const n0 = Q[A3] * e + Q[B3] * f + Q[C3] * g, n1 = Q[A3 + 1] * e + Q[B3 + 1] * f + Q[C3 + 1] * g, n2 = Q[A3 + 2] * e + Q[B3 + 2] * f + Q[C3 + 2] * g, nx = (w[0] * n0 + w[4] * n1 + w[8] * n2) * sc, ny = (w[1] * n0 + w[5] * n1 + w[9] * n2) * sc, nz = (w[2] * n0 + w[6] * n1 + w[10] * n2) * sc, cy = rad > 1e-4 ? y / rad : 1, cz = rad > 1e-4 ? z / rad : 0, nr = ny * cy + nz * cz, nt = nz * cy - ny * cz, face = -nx > nr;
          if (!face && (nr < .15 || rad < R0 * .8)) continue; const v = face ? rad / R0 * 48 : 48 + (x - X0) / (X1 - X0) * 48, row = floor(face ? min(v, 47) : clamp(v, 48, 95)), col = ((floor(Math.atan2(z, y) * K) % TW) + TW) % TW, o = row * TW + col, h = face ? -x : rad; if (face && x > X0 + .25) continue;
          if (!face) prof[row - 48] = max(prof[row - 48], rad); if (h < best[o] - .05) continue; const q = o * 11; if (h > best[o] + .05) { best[o] = h; for (let k = 0; k < 11; k++) sum[q + k] = 0; }
          if (S) tex(S, U[a * 2] * e + U[b * 2] * f + U[c * 2] * g, U[a * 2 + 1] * e + U[b * 2 + 1] * f + U[c * 2 + 1] * g); else { px[0] = m.col[0]; px[1] = m.col[1]; px[2] = m.col[2]; px[3] = 1; px[4] = m.metal; px[5] = m.rough; }
          for (let k = 0; k < 6; k++) sum[q + k] += px[k]; sum[q + 6] += nt; sum[q + 7] += face ? nr : nx; sum[q + 8] += h; sum[q + 9] += nt * nt; sum[q + 10]++;
        }
      }
    }
    // порожні клітинки (камори, рідкі місця) — середнє рядка; висота торця — середня по колу. Рядки 0–9 — кругла маточина зірки: там рівне коло, інакше на середній швидкості видно пунктир
    const hgt = new Float32Array(48); let last = null; const full = y => { for (let x = 0; x < TW; x++) if (sum[(y * TW + x) * 11 + 10]) return true; return false; }; let top = 47; while (top > 0 && !full(top)) top--;
    for (let i = 0; i < ROWS; i++) { const y = i < 48 ? 47 - i : i; if (y === 48) last = null; if (y < 48 && y > top) continue; const av = new Float32Array(11); for (let x = 0; x < TW; x++) { const q = (y * TW + x) * 11, c = sum[q + 10]; if (c) for (let k = 0; k < 10; k++) av[k] += sum[q + k] / c; av[10] += c ? 1 : 0; } const c = av[10]; if (c) { for (let k = 0; k < 10; k++) av[k] /= c; last = av; } else if (last) av.set(last); if (y < 48) hgt[y] = -av[8];
      for (let x = 0; x < TW; x++) { const q = (y * TW + x) * 11, d = sum[q + 10]; for (let k = 0; k < 10; k++) sum[q + k] = y < 10 ? av[k] : d ? sum[q + k] / d : k === 6 || k === 7 || k === 9 ? 0 : av[k]; } }
    for (let y = top + 1; y < 48; y++) { hgt[y] = hgt[top]; sum.copyWithin(y * TW * 11, top * TW * 11, (top + 1) * TW * 11); }
    // сім ширин: 60°/64 · 2^l — ковзне середнє по колу; розкид нормалей переходить у шорсткість
    const out = new Uint8Array(TW * 1344 * 4), b8 = v => clamp(v, 0, 1) * 255 + .5, a = new Float64Array(10);
    for (let l = 0; l < 7; l++) for (let y = 0; y < ROWS; y++) { if (performance.now() - t0 > 5) await rest(); const W = 1 << l; for (let x = 0; x < TW; x++) { a.fill(0); for (let j = 0; j <= W; j++) { const f = W === 1 ? (j ? 0 : 1) : j === 0 || j === W ? .5 / W : 1 / W, q = (y * TW + ((x + j - (W >> 1) + TW) % TW)) * 11; for (let k = 0; k < 10; k++) a[k] += sum[q + k] * f; }
      const o = ((l * ROWS + y) * TW + x) * 4, p = o + 672 * TW * 4, vr = max(0, a[9] - a[6] * a[6]), ro = (a[5] ** 4 + min(vr, .22)) ** .25; for (let k = 0; k < 3; k++) out[o + k] = b8(sqrt(a[k])); out[o + 3] = b8(a[3]); out[p] = b8(ro); out[p + 1] = b8(a[6] * .5 + .5); out[p + 2] = b8(a[7] * .5 + .5); out[p + 3] = b8(a[4]); } }
    A.spun = G.texture(gl, UNIT.uSpun, { w: TW, h: 1344, data: out, wrapS: true });
    // середні кольори латуні й капсуля — по трикутниках денця, що дивляться назад
    const R = rounds[0], p = R.p, I = p.idx, m = A.mats[p.mat], w = R.w, C = [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]], RT = info.round ? info.round.rimT || .16 : .16, PR_ = info.primerR || HR * .37;
    if (m.sm) for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2], N = p.nrm, P = p.pos, U = p.uv; if (N[a * 3] > -.6 || P[a * 3] * w[0] + w[12] > RT) continue;
      for (const [e, f] of [[.34, .33], [.7, .15], [.15, .7], [.15, .15]]) { const g = 1 - e - f, y = (P[a * 3 + 1] * e + P[b * 3 + 1] * f + P[c * 3 + 1] * g) * w[5], z = (P[a * 3 + 2] * e + P[b * 3 + 2] * f + P[c * 3 + 2] * g) * w[10], c_ = C[hypot(y, z) < PR_ ? 0 : 1]; tex(m.sm, U[a * 2] * e + U[b * 2] * f + U[c * 2] * g, U[a * 2 + 1] * e + U[b * 2 + 1] * f + U[c * 2 + 1] * g); for (let j = 0; j < 6; j++) c_[j] += px[j]; c_[6]++; } }
    const [pr, br] = C.map(c => c[6] ? c.map(v => v / c[6]) : [m.col[0], m.col[1], m.col[2], 1, m.metal, m.rough, 1]); A.spinK = { br, pr };
    // профіль: торець від осі до краю, бік, а перед ним — кільце денець
    const V = [], SEG = 72, ring = (x0, r0, v0, x1, r1, v1, nx, nr, k, nx1 = nx, nr1 = nr) => { for (let j = 0; j < SEG; j++) { const a = j / SEG * 2 * PI, b = (j + 1) / SEG * 2 * PI, q = (x, r, t, i, d, v) => V.push(x, r, t, i, d, v, k); if (r0 > 0) { q(x0, r0, a, nx, nr, v0); q(x0, r0, b, nx, nr, v0); q(x1, r1, b, nx1, nr1, v1); } q(x0, r0, a, nx, nr, v0); q(x1, r1, b, nx1, nr1, v1); q(x1, r1, a, nx1, nr1, v1); } };
    const fr = [[hgt[0], 0, .5]]; for (let i = 2; i < 48; i += 3) fr.push([hgt[i], (i + .5) / 48 * R0, i + .5]); fr.push([max(hgt[47], X0), prof[0] || R0, 47.5]); for (let i = 0; i + 1 < fr.length; i++) ring(fr[i][0], fr[i][1], fr[i][2], fr[i + 1][0], fr[i + 1][1], fr[i + 1][2], -1, 0, 1);
    const sd = [[fr[fr.length - 1][0], prof[0] || R0, 48.5]]; for (let i = 1; i < 47; i++) { const a = sd[sd.length - 1], y = prof[i] || a[1]; let bad = i === 1 || i % 12 === 0; for (let j = 1; !bad && j < 3 && i + j < 48; j++) bad = abs((prof[i + j] || y) - y) > .02 || abs(y - a[1]) > .02; if (bad) sd.push([X0 + (i + .5) / 48 * (X1 - X0), y, 48.5 + i]); } sd.push([X1, prof[47] || R0, 95.5]);
    for (let i = 0; i + 1 < sd.length; i++) { const a = sd[i], b = sd[i + 1], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; ring(a[0], a[1], a[2], b[0], b[1], b[2], -(b[1] - a[1]) / l, (b[0] - a[0]) / l, 0); }
    ring(0, info.RC - HR - .01, 0, 0, info.RC + HR + .01, 0, -1, 0, 2); const o = { n: V.length / 7, v: gl.createVertexArray() }; gl.bindVertexArray(o.v); G.buffer(gl, Float32Array.from(V)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12); gl.bindVertexArray(null); A.spinV = o;
  }

  // щити світла: азимут, висота, пів-ширина, пів-висота, м'якість краю (градуси), колір, 1 — холодний контур
  const RIG = [], HZ = [0, 1];
  // сталі числа шейдерів — один раз
  function constants() {
    const S = SET, az = S.az, el = S.el; RIG.length = 0; const rs_ = S.lamp.shade ? S.lamp.shade[0] : 0, hh = max(S.lamp.at[1] - TY, 5), c0 = min(.98, S.lamp.cos + .035), tg = max((hh * sqrt(1 - c0 * c0) / c0 - rs_) / hh, .06); HZ[0] = rs_ / tg; HZ[1] = 1 / sqrt(1 + tg * tg);   // промінь починається від краю плафона, а не від жарівки
    for (const [a, e, ha, he, so, c, g] of S.cards || []) { const A_ = a * D2R, E = e * D2R; RIG.push({ z: [cos(E) * cos(A_), sin(E), cos(E) * sin(A_)], x: [-sin(A_), cos(A_)], h: [Math.tan(ha * D2R), Math.tan(he * D2R)], s: so * D2R, c, g: g || 0, k: 1 }); }
    const bp = PR.back, tp = PR.table, sp = PR.soft;
    gl.useProgram(bp.p); gl.uniform4f(bp.u.uArc, az[0] * D2R, (az[1] - az[0]) * D2R, el[1] * D2R, (el[1] - el[0]) * D2R); gl.uniform4f(bp.u.uArcB, (S.soft || .5) * D2R, 0, 0, 0);
    const ci = S.city || [0, 62, 13, 1]; gl.useProgram(PR.bokeh.p); gl.uniform4f(PR.bokeh.u.uCity, ci[0] * D2R, ci[1] * D2R, ci[2] * D2R, ci[3]);
    gl.useProgram(tp.p); const tt = S.table || [1 / 64, 1 / 64, .31, .47], ya = (S.yaw || 0) * D2R, mo = S.moon || [700, 360, -260], mc = S.moonc || [.5, .7, 1], wi = S.win || [-145, 205, -68, 162]; gl.uniform4f(tp.u.uTabT, tt[0], tt[1], tt[2], tt[3]); gl.uniform4f(tp.u.uTabR, cos(ya), sin(ya), S.turn ? 1 : 0, 0); gl.uniform4f(tp.u.uMoon, mo[0], mo[1], mo[2], 0); gl.uniform4f(tp.u.uMoonC, mc[0], mc[1], mc[2], S.moonp ?? 1); gl.uniform4f(tp.u.uWin, wi[0], wi[1], wi[2], wi[3]); const tk = S.wood || [1, 1, 1, 1], rs = info.rest || [13, -.9]; gl.uniform4f(tp.u.uTabK, tk[0], tk[1], tk[2], tk[3]); gl.uniform4f(tp.u.uFoot, rs[0], 0, 2.05, 0);
    gl.useProgram(sp.p); gl.uniform4f(sp.u.uNF, 16, 120, S.lamp.soft || S.lamp.r, 0);
  }

  // ══ частинки: дим, спалах, іскри — кільцевий запас без створення об'єктів ══
  const MP = 96, F = { n: 0, live: 0, x: new Float32Array(MP), y: new Float32Array(MP), z: new Float32Array(MP), vx: new Float32Array(MP), vy: new Float32Array(MP), vz: new Float32Array(MP), a: new Float32Array(MP).fill(9), l: new Float32Array(MP).fill(1), s: new Float32Array(MP), gr: new Float32Array(MP), r: new Float32Array(MP), vr: new Float32Array(MP), o: new Float32Array(MP), kind: new Uint8Array(MP), fr: new Float32Array(MP), k: new Uint8Array(MP), out: new Float32Array(MP * 12) };
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, rr = (a, b) => a + (b - a) * rnd();   // дрібниці вигляду; переможця вирішує не це
  function spawn(k, kind, x, y, z, vx, vy, vz, life, size, grow, op, fr) { const i = F.n; F.n = (i + 1) % MP; F.k[i] = k; F.kind[i] = kind; F.x[i] = x; F.y[i] = y; F.z[i] = z; F.vx[i] = vx; F.vy[i] = vy; F.vz[i] = vz; F.a[i] = 0; F.l[i] = life; F.s[i] = size; F.gr[i] = grow; F.r[i] = rr(0, 6.283); F.vr[i] = rr(-.5, .5); F.o[i] = op; F.fr[i] = fr; return i; }

  const v3 = [0, 0, 0], tmpA = new Float32Array(16), tmpB = new Float32Array(16), tmpC = new Float32Array(16), xf = (m, x, y, z, o) => { o[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; o[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; o[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return o; };

  // ══ крок руху ══
  function sim(dt) {
    time += dt; let live = 0;
    // лампа гойдається після пострілу
    lamp.va += (-lamp.a * 9.5 - lamp.va * .55) * dt; lamp.a += lamp.va * dt; lamp.vb += (-lamp.b * 9.5 - lamp.vb * .55) * dt; lamp.b += lamp.vb * dt;
    if (abs(lamp.a) + abs(lamp.b) + abs(lamp.va) * .3 + abs(lamp.vb) * .3 > .0012) { live = 1; for (let k = 0; k < N; k++) W[k].dirty = true; }
    if (L.t < 1) { L.t = min(1, L.t + dt / L.d); const e = smooth(L.t); for (let i = 0; i < LK; i++) L.cur[i] = mix(L.from[i], L.to[i], e); live = 1; }
    dip *= exp(-dt * 4.5);
    for (let k = 0; k < N; k++) {
      const g = W[k], v = views[k];
      if (v.t < 1) { v.t = min(1, v.t + dt / v.d); const e = smooth(v.t); for (let i = 0; i < PK; i++) v.cur[i] = mix(v.from[i], v.to[i], e); live = 1; }
      // віддача: 90 мс угору, 520 мс назад
      const f0 = g.fl; g.fl += dt; if (f0 < KICK) { const t = g.fl; g.rec = t < .09 ? outCubic(t / .09) : t < KICK ? 1 - inOut((t - .09) / .52) : 0; g.dirty = true; live = 1; }
      g.shake *= exp(-dt * 6.5); if (g.shake > .002) live = 1;
      if (g.smoke > 0) { g.smoke -= dt; live = 1; g.sm += dt; if (g.sm > .085) { g.sm = 0; const m = info.muzzle; xf(g.m, m[0] + .3, m[1], m[2], v3); spawn(k, 0, v3[0], v3[1], v3[2], rr(1, 5), rr(3, 6), rr(-1.5, 1.5), rr(1.8, 2.8), .55, 1.5, .34 * min(1, g.smoke), rr(0, 3.99)); } }
      // швидкість барабана → розмиття
      const da = g.spin - g.drawn; g.drawn = g.spin;
      const w = dt > 0 ? abs(da) / dt : 0, st = max(abs(da), abs(da) > .004 ? w / 60 : 0), arc = max(st, mix(st, 1.05, smooth((st - .21) / .30))), top = min(arc, 1.5);   // від чверті оберту камори за кадр око вже плутає, куди крутиться, — там змазуємо на цілий крок (рівне кільце)
      if (top < .02 && abs(g.arc) >= .02) g.dirty = true;   // поки барабан розмитий, тінь зброї та сама
      g.arc = da < 0 ? -top : top; g.veil = smooth((top - .035) / .11); g.str += clamp(da, -.35, .35);
      for (const c of g.ch) if (c.st === 2) { c.t += dt; live = 1; if (ahead(c.t) > info.muzzle[0] - 6) c.st = 0; }   // у стволі, далеко від дульного зрізу: ззаду його вже не видно
      bones(g);
    }
    // частинки
    F.live = 0;
    for (let i = 0; i < MP; i++) {
      if (F.a[i] >= F.l[i]) continue; F.a[i] += dt; if (F.a[i] >= F.l[i]) continue; F.live++;
      const d = F.kind[i] === 0 ? exp(-dt * 2.6) : F.kind[i] === 3 ? exp(-dt * 1.5) : 1; F.vx[i] *= d; F.vz[i] *= d; F.vy[i] = F.kind[i] === 0 ? mix(5.2, F.vy[i], d) : F.kind[i] === 3 ? F.vy[i] - 420 * dt : F.vy[i];
      if (F.kind[i] === 0) { const s = time * .7 + i; F.vx[i] += sin(s * 1.3 + F.y[i] * .16) * 9 * dt; F.vz[i] += cos(s + F.y[i] * .13) * 9 * dt; }
      F.x[i] += F.vx[i] * dt; F.y[i] += F.vy[i] * dt; F.z[i] += F.vz[i] * dt; F.r[i] += F.vr[i] * dt; F.s[i] += F.gr[i] * dt * (F.kind[i] === 0 ? 1 + 2.2 * exp(-F.a[i] * 3) : 1);
      if (F.kind[i] === 3 && F.y[i] < TY) { F.y[i] = TY + .02; F.vy[i] *= -.35; F.vx[i] *= .6; F.vz[i] *= .6; }
    }
    if (F.live) live = 1; api.busy = !!live; return live;
  }

  // ══ матриці частин ══
  const ONE = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  let BU = null;   // масив, куди пишемо зараз (у кадрі нічого не створюємо)
  function put(i, m) { const u = BU, o = RX + NB * 4 + i * 12; u[o] = m[0]; u[o + 1] = m[4]; u[o + 2] = m[8]; u[o + 3] = m[12]; u[o + 4] = m[1]; u[o + 5] = m[5]; u[o + 6] = m[9]; u[o + 7] = m[13]; u[o + 8] = m[2]; u[o + 9] = m[6]; u[o + 10] = m[10]; u[o + 11] = m[14]; }
  function cap(m, i, x0, y0, x1, y1, r) { const u = BU, o = 20 + i * 8; xf(m, x0, y0, 0, v3); u[o] = v3[0]; u[o + 1] = v3[1]; u[o + 2] = v3[2]; u[o + 3] = r; xf(m, x1, y1, 0, v3); u[o + 4] = v3[0]; u[o + 5] = v3[1]; u[o + 6] = v3[2]; }
  const LOW = [-7, -12.3], RX = 44, REC = .117, PUSH = .82, KICK = .61, SLIM = .85;   // RX — де в буфері починаються кістки; REC, PUSH — віддача: кут, рад, і поштовх назад, см; KICK — скільки вона триває, с
  const inOut = t => (t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)), ahead = t => 4.8 * (t / .14) ** 1.5;   // шлях патрона вперед, см: камору (4,8 см) проходить за 0,14 с, ствол — ще за 0,14
  function bones(g) {
    const u = BU = A.gunU[g.k].d;
    const J = info, low = J.grip ? J.grip.low : LOW, H = J.hammer, a = H.rest + (H.cocked - H.rest) * g.ham;
    rotZ(g.m, g.rec * REC, low[0] - 1.5, low[1]); g.m[12] -= g.rec * PUSH; put(0, g.m);
    rotX(tmpA, J.crane.angle * g.crane, J.crane.axis[0], J.crane.axis[1]); mul(tmpA, g.m, tmpA); put(1, tmpA); g.cr.set(tmpA); put(6, ONE);
    rotX(tmpB, g.spin, 0, 0); mul(tmpB, tmpA, tmpB); g.cyl.set(tmpB); put(2, tmpB); put(3, tmpB);
    rotZ(tmpC, a, H.pin[0], H.pin[1]); mul(tmpC, g.m, tmpC); put(4, tmpC);
    rotZ(tmpC, J.trigger.max * g.trig, J.trigger.pin[0], J.trigger.pin[1]); mul(tmpC, g.m, tmpC); put(5, tmpC);
    g.out = g.crane > .001; let nr = 0; const len = J.round ? J.round.length : 4.5;
    for (const c of g.ch) {
      if (!c.st) continue; const an = c.i * PI / 3, y = J.RC * cos(an), z = J.RC * sin(an), i = nr++; let dark = 1;
      if (c.st === 2) {   // постріл: патрон іде вперед уздовж осі камори. Фланець ширший за камору — тож від першої миті патрон на SLIM вужчий і стінок не торкається
        const x = ahead(c.t); compose(c.m, x, y, z, sin(c.i * .85), 0, 0, cos(c.i * .85), 1, SLIM, SLIM); dark = .4 / (.4 + x * x);   // що глибше, то менше світла: денце темнішає й зникає
      } else {   // у каморі або на вході до неї
        const s = c.seat, roll = c.i * 1.7;      // летить рівно вздовж осі своєї камори, без заходу збоку
        compose(c.m, -(1 - s) * (len + 6), y, z, sin(roll / 2), 0, 0, cos(roll / 2), 1, 1, 1); if (s < .999) g.out = true;
      }
      mul(c.m, tmpB, c.m); put(RB + i, c.m); u[RX + (RB + i) * 4] = dark;
    }
    g.nR = nr;
    // капсули для затінення відблисків на столі: ствол, рама, руків'я
    cap(g.m, 0, 4, .6, J.muzzle[0], J.muzzle[1] - .3, 1.1); cap(g.m, 1, -1.5, -.6, 5, -.6, 2.7); cap(g.m, 2, -3, -4, low[0], low[1] + 1, 1.5);
  }

  const sq = x => x * x;

  // ══ камера ══
  function view(v, g) {
    const c = v.cur, b = .5 + .5 * L.cur[0], s = g.shake, t = time, az = c[3] + (sin(t * .43) * .0045 + sin(t * .97 + 1) * .0018) * b + s * .020 * sin(t * 61), el = c[4] + (sin(t * .37 + 2) * .0035 + sin(t * .83) * .0015) * b - s * .030 * sin(t * 47 + .6), ro = s * .022 * sin(t * 39);
    const fx = cos(el) * cos(az), fy = -sin(el), fz = cos(el) * sin(az), h = 1 / hypot(fx, fz); let rx = -fz * h, ry = 0, rz = fx * h, ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    if (ro) { const cr = cos(ro), sr = sin(ro), ax = rx, ay = ry, a2 = rz; rx = ax * cr + ux * sr; ry = ay * cr + uy * sr; rz = a2 * cr + uz * sr; ux = ux * cr - ax * sr; uy = uy * cr - ay * sr; uz = uz * cr - a2 * sr; }
    const d = c[5], asp = v.w / v.h, ty = max(c[7], c[6] / asp) / d, tx = ty * asp, ex = c[0] - fx * d, ey = c[1] - fy * d - s * .10 * sin(t * 53), ez = c[2] - fz * d;
    v.eye[0] = ex; v.eye[1] = ey; v.eye[2] = ez; v.R[0] = rx; v.R[1] = ry; v.R[2] = rz; v.U[0] = ux; v.U[1] = uy; v.U[2] = uz; v.F[0] = fx; v.F[1] = fy; v.F[2] = fz; v.tx = tx; v.ty = ty;
    persp(tmpA, tx, ty, 2, 420, c[8], c[9]); look(tmpB, ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz); mul(v.vp, tmpA, tmpB);
  }

  // ══ дані кадру в буфери ══
  const LVP = new Float32Array(16), DOWN = [0, -1, 0], NIL = [1, 1, 1, 1];
  function lampPose() {
    const S = SET.lamp, h = 62, y0 = S.at[1] + h, a = lamp.a, b = lamp.b;   // гойдається від стелі
    rotZ(tmpA, a, S.at[0], y0); rotX(tmpB, b, y0, S.at[2]); mul(lamp.sway, tmpA, tmpB); xf(lamp.sway, S.at[0], S.at[1] + 2.5, S.at[2], lamp.p); const m = lamp.sway, d = S.dir || DOWN, l = 1 / sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]); lamp.ax[0] = (m[0] * d[0] + m[4] * d[1] + m[8] * d[2]) * l; lamp.ax[1] = (m[1] * d[0] + m[5] * d[1] + m[9] * d[2]) * l; lamp.ax[2] = (m[2] * d[0] + m[6] * d[1] + m[10] * d[2]) * l;
    // вид із лампи на револьвер — для тіні
    const p = lamp.p; let fx = 4 - p[0], fy = -3.5 - p[1], fz = -1 - p[2]; const q = 1 / hypot(fx, fy, fz); fx *= q; fy *= q; fz *= q; let rx = 1 - fx * fx, ry = -fx * fy, rz = -fx * fz; const w = 1 / hypot(rx, ry, rz); rx *= w; ry *= w; rz *= w; const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    look(tmpA, p[0], p[1], p[2], rx, ry, rz, ux, uy, uz, fx, fy, fz); persp(tmpB, 21 * q, 21 * q, 16, 120); mul(LVP, tmpB, tmpA);
  }
  function fill(v, g) {
    const u = A.scene[v.k].d, S = SET, c = L.cur, X = S.mix || NIL, fl = g.fl < .034 ? 1 : exp(-(g.fl - .034) / .030), f = fl < .002 ? 0 : fl;
    u.set(v.vp, 0); u[16] = v.eye[0]; u[17] = v.eye[1]; u[18] = v.eye[2]; u[19] = time % 3600; for (let i = 0; i < 3; i++) { u[20 + i] = v.R[i]; u[24 + i] = v.U[i]; u[28 + i] = v.F[i]; } u[23] = v.tx; u[27] = v.ty; u[31] = v.cur[10];
    u[32] = v.x; u[33] = v.y; u[34] = v.w; u[35] = v.h; u[36] = lamp.p[0]; u[37] = lamp.p[1]; u[38] = lamp.p[2]; u[39] = S.lamp.r; u[40] = lamp.ax[0]; u[41] = lamp.ax[1]; u[42] = lamp.ax[2]; u[43] = S.lamp.cos;
    const pw = S.lamp.power * c[0]; u[44] = S.lamp.col[0] * pw; u[45] = S.lamp.col[1] * pw; u[46] = S.lamp.col[2] * pw; u[47] = S.haze * c[5] * mix(1, 3.2, smooth((v.cur[5] - 30) / 45));   // промінь видно на загальному плані, а зблизька чорне лишається чорним
   
    const m = info.muzzle; xf(g.m, m[0] + 2.2, m[1], m[2], v3); u[48] = v3[0]; u[49] = v3[1]; u[50] = v3[2]; u[51] = f; const fc = S.flash; u[52] = fc[0]; u[53] = fc[1]; u[54] = fc[2]; u[55] = fc[3];
    u[56] = X[0] * c[1]; u[57] = X[1] * c[2]; u[58] = X[2] * c[3]; u[59] = X[3] * c[4] * (1 - .28 * dip); const co = S.cool; u[60] = co[0]; u[61] = co[1]; u[62] = co[2]; u[63] = co[3] * c[6]; const tb = S.top; u[64] = TY; u[65] = tb[0]; u[66] = tb[1]; u[67] = tb[2];
    for (let i = 0; i < 9; i++) { u[68 + i * 4] = S.sh[i][0]; u[69 + i * 4] = S.sh[i][1]; u[70 + i * 4] = S.sh[i][2]; }
    u[104] = HZ[0]; u[105] = HZ[1]; for (let i = 0; i < 7; i++) { const o = 108 + i * 12, r = RIG[i], k = r ? r.k * (r.g ? c[6] : c[1]) : 0; if (r) { u[o] = r.z[0]; u[o + 1] = r.z[1]; u[o + 2] = r.z[2]; u[o + 3] = r.s; u[o + 4] = r.x[0]; u[o + 5] = r.x[1]; u[o + 6] = r.h[0]; u[o + 7] = r.h[1]; u[o + 8] = r.c[0] * k; u[o + 9] = r.c[1] * k; u[o + 10] = r.c[2] * k; } else for (let j = 0; j < 12; j++) u[o + j] = j === 2 ? 1 : 0; }
    gl.bindBuffer(gl.UNIFORM_BUFFER, A.scene[v.k].b); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, u);
    const q = A.gunU[g.k].d; q.set(LVP, 0); q[16] = SOFT[0]; q[17] = SOFT[1]; q[18] = 1 / SOFT[2]; q[19] = 1 / SOFT[3]; gl.bindBuffer(gl.UNIFORM_BUFFER, A.gunU[g.k].b); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, q);
  }
  const SOFT = [-26, -24, 64, 48];   // ділянка столу з м'якою тінню: x, z, розміри

  let nCalls = 0, nTris = 0; const draw = (r, inst) => { gl.drawElementsInstanced(gl.TRIANGLES, r.n, gl.UNSIGNED_INT, r.first * 4, inst); nCalls++; nTris += r.n / 3 * inst; }, arr = (mode, n, inst) => { gl.drawArraysInstanced(mode, 0, n, inst); nCalls++; nTris += mode === gl.TRIANGLES ? n / 3 * inst : mode === gl.TRIANGLE_STRIP ? (n - 2) * inst : 0; };

  function shadows() {
    let any = false; for (let k = 0; k < N; k++) any = any || W[k].dirty; if (!any) return;
    const d = PR.depth, s = PR.soft; gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.enable(gl.SCISSOR_TEST);
    for (let k = 0; k < N; k++) {
      const g = W[k]; if (!g.dirty) continue; g.dirty = false; gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, A.scene[k].b); gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, A.gunU[k].b);
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fDep); gl.viewport(k * 1024, 0, 1024, 1024); gl.scissor(k * 1024, 0, 1024, 1024); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(d.p); gl.bindVertexArray(A.gunV); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      gl.uniform1i(d.u.uBase, 0); draw(A.lGun, 1); if (g.nR) { gl.uniform1i(d.u.uBase, RB); draw(A.lRound, g.nR); }
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fSoft); gl.viewport(k * 256, 0, 256, 192); gl.scissor(k * 256, 0, 256, 192); gl.useProgram(s.p); gl.uniform4f(s.u.uShT, k * .5, .5, 0, 0); gl.bindVertexArray(A.none); arr(gl.TRIANGLES, 3, 1); gl.enable(gl.DEPTH_TEST);
    }
    gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function mat(p, r, brass) {
    const m = A.mats[r.mat]; gl.uniform4f(p.u.uTint, m.col[0], m.col[1], m.col[2], m.ao || 1); gl.uniform4f(p.u.uMat, m.metal, m.rough, m.nscale, m.map ? 1 : 0); gl.uniform1i(p.u.uBrass, brass);
    if (m.map) { gl.activeTexture(gl.TEXTURE0 + UNIT.uCol); gl.bindTexture(gl.TEXTURE_2D, m.tCol.t); gl.activeTexture(gl.TEXTURE0 + UNIT.uOrm); gl.bindTexture(gl.TEXTURE_2D, m.tOrm.t); gl.activeTexture(gl.TEXTURE0 + UNIT.uNrm); gl.bindTexture(gl.TEXTURE_2D, m.tNrm.t); }
  }
  const seen = (v, p, r) => { const x = p[0] - v.eye[0], y = p[1] - v.eye[1], z = p[2] - v.eye[2], d = x * v.F[0] + y * v.F[1] + z * v.F[2]; return d > -r && abs(x * v.R[0] + y * v.R[1] + z * v.R[2]) < d * v.tx + r * 1.4 && abs(x * v.U[0] + y * v.U[1] + z * v.U[2]) < d * v.ty + r * 1.4; };   // чи видно кулю
  function paint(v, g) {
    gl.viewport(v.x, v.y, v.w, v.h); if (N > 1) { gl.enable(gl.SCISSOR_TEST); gl.scissor(v.x, v.y, v.w, v.h); }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, A.scene[v.k].b); gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, A.gunU[g.k].b);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);
    let p = PR.gun; gl.useProgram(p.p); gl.uniform4f(p.u.uShT, g.k * .5, .5, 1 / 1024, 0); gl.bindVertexArray(A.gunV); gl.uniform1i(p.u.uBase, 0);
    const sharp = g.veil < .999; for (const r of sharp ? A.rGun : A.rRest) { mat(p, r, 0); draw(r, 1); }
    if (g.nR && sharp) { gl.uniform1i(p.u.uBase, RB); mat(p, A.rRound[0], 1); draw(!g.out ? A.rHead : N > 1 ? A.lRound : A.rRound[0], g.nR); }
    gl.disable(gl.CULL_FACE); p = PR.solid;
    if (seen(v, lamp.p, 14)) { gl.useProgram(p.p); gl.uniform4f(p.u.uShT, g.k * .5, .5, 1 / 1024, 0); gl.uniformMatrix4fv(p.u.uSway, false, lamp.sway); gl.bindVertexArray(A.lampV.v); arr(gl.TRIANGLES, A.lampV.n, 1); }
    gl.bindVertexArray(A.none); gl.depthMask(false); gl.useProgram(PR.back.p); arr(gl.TRIANGLES, 3, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(PR.bokeh.p); arr(gl.TRIANGLE_STRIP, 4, 84);
    gl.depthMask(true); p = PR.table; gl.useProgram(p.p); gl.uniform4f(p.u.uRoom, 260, 275, g.k * .5, .5); arr(gl.TRIANGLE_STRIP, 4, 1);
    if (g.veil > .002) {   // барабан крутиться: поверх чіткого (або замість нього) — точне середнє за дугу цього кадру
      let bits = 0; for (const c of g.ch) if (c.st === 1 && c.seat > .98) bits |= 1 << c.i; const { br, pr } = A.spinK, T2 = 2 * PI;
      p = PR.spin; gl.useProgram(p.p); gl.uniform4f(p.u.uShT, g.k * .5, .5, 1 / 1024, 0); gl.uniform4f(p.u.uSpin, g.spin - floor(g.spin / T2) * T2, g.arc, bits, g.veil); gl.uniform4f(p.u.uRing, info.RC, info.headR, info.primerR || .3, info.caseR + .02); gl.uniform4f(p.u.uBr, br[0], br[1], br[2], br[3]); gl.uniform4f(p.u.uBr2, br[4], br[5], g.str - floor(g.str / T2) * T2, smooth((abs(g.arc) - .3) / .5)); gl.uniform4f(p.u.uPr, pr[0], pr[1], pr[2], pr[4]);
      gl.uniformMatrix4fv(p.u.uSway, false, g.cr); gl.bindVertexArray(A.spinV.v); gl.enable(gl.CULL_FACE); arr(gl.TRIANGLES, A.spinV.n, 1); gl.disable(gl.CULL_FACE); gl.bindVertexArray(A.none);
    }
    gl.depthMask(false);
    if (L.cur[0] > .01) { gl.useProgram(PR.dust.p); arr(gl.POINTS, 220, 1); }
    const n = sprites(g, v); if (n) { gl.useProgram(PR.fx.p); gl.bindVertexArray(A.fxV); arr(gl.TRIANGLE_STRIP, 4, n); }
    gl.depthMask(true); if (N > 1) gl.disable(gl.SCISSOR_TEST);
  }
  let sn = 0;
  function push(x, y, z, s, r, a, kind, fr, c0, c1, c2, c3) { const o = F.out, q = sn++ * 12; o[q] = x; o[q + 1] = y; o[q + 2] = z; o[q + 3] = s; o[q + 4] = r; o[q + 5] = a; o[q + 6] = kind; o[q + 7] = fr; o[q + 8] = c0; o[q + 9] = c1; o[q + 10] = c2; o[q + 11] = c3; }
  // спрайти кадру: спершу дим, потім спалах та іскри
  function sprites(g, v) {
    sn = 0;
    for (let i = 0; i < MP && sn < 80; i++) if (F.k[i] === g.k && F.kind[i] === 0 && F.a[i] < F.l[i]) { const e = F.a[i] / F.l[i]; push(F.x[i], F.y[i], F.z[i], F.s[i], F.r[i], F.o[i] * min(1, F.a[i] * 14) * (1 - e) * (1 - e), 0, F.fr[i] + F.a[i] * .35, 1, 0, 0, 0); }
    if (g.fl < .16) { const m = info.muzzle, f = g.fl < .034 ? 1 : exp(-(g.fl - .034) / .022), S = SET.flash; xf(g.m, m[0] + 1.6, m[1], m[2], v3); const s = 5.5 + g.fl * 60;
      push(v3[0], v3[1], v3[2], 40, 0, f * .55, 2, 7, S[0] * .5, S[1] * .42, S[2] * .34, 0); push(v3[0], v3[1], v3[2], s, g.fr || 0, f, 1, 4 + ((g.shots || 0) % 3), 5, 3.4, 1.7, 0); push(v3[0], v3[1], v3[2], s * .55, (g.fr || 0) + 1.3, f, 1, 4 + (((g.shots || 0) + 1) % 3), 6, 5, 3.4, 0);
      xf(g.m, (info.cylX ? info.cylX[1] : 5) + .25, m[1], -1.5, v3); push(v3[0], v3[1], v3[2], 2.6 + g.fl * 20, (g.fr || 0) * 2, f * .9, 1, 5, 4, 2.6, 1.2, 0); }
    for (let i = 0; i < MP && sn < 96; i++) if (F.k[i] === g.k && F.kind[i] === 3 && F.a[i] < F.l[i]) { const l = hypot(F.vx[i], F.vy[i], F.vz[i]) || 1, e = 1 - F.a[i] / F.l[i]; push(F.x[i], F.y[i], F.z[i], .035, 0, e * 2.2, 3, 0, F.vx[i] / l, F.vy[i] / l, F.vz[i] / l, min(1.6, l * .008) + .06); }
    if (sn) { gl.bindBuffer(gl.ARRAY_BUFFER, A.fxB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, F.out, 0, sn * 12); } return sn;
  }

  function render() {
    nCalls = nTris = 0; T.poll(); T.begin(); lampPose();
    for (let k = 0; k < N; k++) { view(views[k], W[k]); fill(views[k], W[k]); }
    shadows(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT); for (let k = 0; k < N; k++) paint(views[k], W[k]); T.end(); stats.calls = nCalls; stats.tris = Math.round(nTris); stats.gpu = T.ms; stats.drawn++;
  }

  const gunApi = k => { const g = W[k]; const set = (f, v) => { if (g[f] !== v) { g[f] = v; g.dirty = true; moved = 1; } };
    return { spin: v => { if (g.spin !== v) { g.spin = v; moved = 1; if (abs(g.arc) < .02) g.dirty = true; } }, crane: v => set('crane', v), hammer: v => set('ham', v), trigger: v => set('trig', v), get kick() { return g.fl < KICK; },
      round(i, on) { const c = g.ch[i]; c.st = on ? 1 : 0; c.seat = 1; moved = 1; g.dirty = true; },
      seat(i, v) { const c = g.ch[i]; if (c.seat !== v) { c.seat = v; moved = 1; g.dirty = true; } },
      fire(i) {
        const c = g.ch[i]; c.st = 2; c.t = 0; moved = 1; g.dirty = true; g.fl = 0; g.shake = 1; dip = 1; g.smoke = 1.5; g.shots = (g.shots || 0) + 1; g.fr = rr(0, 6.283); lamp.va += rr(.10, .16); lamp.vb += rr(-.1, .1);
        const m = info.muzzle; xf(g.m, m[0] + 1, m[1], m[2], v3); const [x, y, z] = v3; for (let q = 0; q < 11; q++) { const s = q / 11; spawn(k, 0, x + s * 5, y, z, 95 * (1 - s) + rr(-8, 8), rr(-5, 16), rr(-16, 16), rr(2.2, 3.8), rr(1.3, 2.6), rr(3.4, 5.2), rr(.34, .5), rr(0, 3.99)); }
        for (const sz of [-1, 1]) for (let q = 0; q < 2; q++) spawn(k, 0, (info.cylX ? info.cylX[1] : 5) + .2, y, sz * 1.8, rr(-4, 4), rr(6, 14), sz * rr(14, 34), rr(1.6, 2.6), rr(.8, 1.4), rr(2.6, 3.8), rr(.26, .4), rr(0, 3.99));
        for (let q = 0; q < 22; q++) spawn(k, 3, x, y, z, rr(60, 330), rr(-50, 90), rr(-95, 95), rr(.12, .5), .03, 0, 1, 0); },
      anchor(i, out) {   // де на екрані камора i (пікселі сторінки) і який у ній радіус денця
        const v = views[k], m = v.vp; xf(g.cyl, 0, info.RC * cos(i * PI / 3), info.RC * sin(i * PI / 3), v3); const [x, y, z] = v3, w = m[3] * x + m[7] * y + m[11] * z + m[15], sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
        out.x = (v.x + (sx * .5 + .5) * v.w) / scale; out.y = (cv.height - v.y - (sy * .5 + .5) * v.h) / scale; out.r = info.headR / (w * v.ty) * v.h * .5 / scale; return out; },
      reset() { Object.assign(g, { spin: 0, drawn: 0, arc: 0, veil: 0, crane: 0, ham: 0, trig: 0, rec: 0, fl: 1e3, smoke: 0, shake: 0, dirty: true }); for (const c of g.ch) { c.st = 0; c.seat = 1; } for (let q = 0; q < MP; q++) if (F.k[q] === k) F.a[q] = 1e3; moved = 1; } };
  };
  const GA = [gunApi(0), gunApi(1)];

  function resize() {
    cssW = max(2, cv.clientWidth || cv.width); cssH = max(2, cv.clientHeight || cv.height); const dpr = min(2, self.devicePixelRatio || 1); scale = dpr * min(1, sqrt(MAXPX / (cssW * cssH * dpr * dpr))); const w = max(2, Math.round(cssW * scale)), h = max(2, Math.round(cssH * scale)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } scale = w / cssW;
    if (N > 1 && cssH > cssW) { const m = h >> 1; Object.assign(views[0], { x: 0, y: h - m, w, h: m }); Object.assign(views[1], { x: 0, y: 0, w, h: h - m }); }   // вузьке вікно (телефон): половини одна над одною, інакше денця дрібніші за найменший текст
    else if (N > 1) { const m = w >> 1; Object.assign(views[0], { x: 0, y: 0, w: m, h }); Object.assign(views[1], { x: m, y: 0, w: w - m, h }); } else Object.assign(views[0], { x: 0, y: 0, w, h }); stats.px = w * h; moved = 1;
  }

  const api = {
    stats, busy: false, lost: false, force: false, CAMS, LIGHTS, SET: null,
    gun: k => GA[k], resize, retune: () => { constants(); moved = 1; }, get gl() { return gl; }, get timer() { return T; }, get P() { return P; }, views, W, lamp,
    setGuns(n) { N = n; for (const g of W) g.dirty = true; resize(); for (const v of views) { v.t = 1; v.cur.set(posed(v.name)); } },
    camera(name, seconds = 1, k) { for (let i = 0; i < 2; i++) if (k === undefined || k === null || k === i) { const v = views[i], c = posed(name); v.name = name; v.from.set(v.cur); v.to.set(c); v.d = max(seconds, .001); v.t = seconds > 0 ? 0 : 1; if (!(seconds > 0)) v.cur.set(c); } moved = 1; },
    light(name, seconds = 1) { L.name = name; L.from.set(L.cur); L.to.set(LIGHTS[name] || LIGHTS.on); L.d = max(seconds, .001); L.t = seconds > 0 ? 0 : 1; if (!(seconds > 0)) L.cur.set(L.to); moved = 1; },
    frame(dt) {
      if (dead || lost || !ready || document.hidden) return false; pend += dt; const now = performance.now(), gap = now - lastDraw; if (!api.force && gap < 9.5) return false; if (!api.force && !moved && !api.busy && gap < 32) return false;
      const t0 = performance.now(), d = min(pend, .1); pend = 0; lastDraw = now; moved = 0; sim(d); render(); const ms = performance.now() - t0; stats.cpu = stats.cpu ? stats.cpu * .9 + ms * .1 : ms; if (stats.log) stats.log.push(ms); return true;
    },
    async warm() {   // кожен шейдер, буфер і ефект — уже намальований хоч раз, порціями; зупинок у грі після цього нема
      if (warmed || lost) return; resize(); const k2 = N - 1, cam = views.map(v => v.cur.slice()), all = f => { for (let k = 0; k <= k2; k++) f(GA[k], W[k], k); }, shot = async dt => { sim(dt); render(); await G.fence(gl); if (dead) throw new Error('закрито'); };
      L.cur.set(LIGHTS.on); all(g => { for (let i = 0; i < 6; i++) g.round(i, i < 2); }); all((g, w, k) => views[k].cur.set(posed('intro'))); await shot(.016);
      all((g, w, k) => { views[k].cur.set(posed('main')); g.fire(1); g.spin(.6); }); await shot(.016);
      await shot(.05);
      for (let k = 0; k < 2; k++) GA[k].reset(); views.forEach((v, k) => v.cur.set(cam[k])); L.cur.set(L.to); lamp.a = lamp.b = lamp.va = lamp.vb = 0; dip = 0; gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); warmed = true; moved = 1; mark('прогріто');
    },
    dispose() { if (dead) return; dead = true; cv.removeEventListener('webglcontextlost', onLost); cv.removeEventListener('webglcontextrestored', onBack); const x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
  resize(); const data = load(); data.catch(() => {}); begin(); await build(await data); api.SET = SET; tell(1); resize(); api.ready = Promise.resolve(api); return api;
}
