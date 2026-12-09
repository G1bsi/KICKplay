/* ══════════════════════════════════════════════════════════════
   shootout.js — ФІНАЛ Батл Рояля: перестрілка прямо на острові лобі, у місці, де закінчилась зона.
   Та сама сцена й рендерер, що й у лобі (RV): лобійних бійців ховаємо, фіналісти стартують там, де стояли.
   Укриття — будинки, контейнери, скелі, стовбури дерев острова (колайдери з island3.json + межі моделей),
   плюс розкидані ящики (розлітаються на дошки) й вибухові бочки. Вода й круті схили — непрохідні.
   Відлік → бій: черги, гранати, ragdoll, кругла зона, що стискається. Останнє вбивство — сповільнене,
   далі заставка чемпіона. Після «Готово» лобі повертається як було, переможець стоїть там, де виграв.
   Контракт: window.RSO = { start(finalists, {onWinner, center:{x,z}, pos:{nick:{x,z}}}), stop(), focusNext(dir), toggleOverview(), toggleFly(), toggleFps() }
   finalists: [{nick, col, row, startHP}]. Переможця визначає сама симуляція (крипто-сід).
   ══════════════════════════════════════════════════════════════ */
function rsoFocusNext(dir) { if (window.RSO) window.RSO.focusNext(dir); }
function rsoToggleOverview() { if (window.RSO) window.RSO.toggleOverview(); }
function rsoToggleFly() { if (window.RSO && window.RSO.toggleFly) window.RSO.toggleFly(); }
function rsoToggleFps() { if (window.RSO && window.RSO.toggleFps) window.RSO.toggleFps(); }

(function () {
'use strict';
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
let _rs = 1;
function seedRng() { try { _rs = ((typeof secureRandomInt === 'function' ? secureRandomInt(0x7fffffff) : Math.random() * 0x7fffffff) | 1) >>> 0; } catch (e) { _rs = (Math.random() * 1e9) | 1; } }
function rnd() { _rs = (_rs + 0x6D2B79F5) | 0; let t = Math.imul(_rs ^ (_rs >>> 15), 1 | _rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
const V3 = () => new THREE.Vector3();

let W = null;      // світ (рендерер, сцена, арена) — створюється один раз
let G = null;      // поточний бій
let raf = 0, lastT = 0;

// ── DOM: HUD фіналу (MOBA): рядок портретів зверху, анонси подій, картка бійця, панель камери, кілфід ──
function ensureDom() {
  const root = document.getElementById('royale-shootout');
  if (!root || root._br2) return root;
  root._br2 = true;
  root.innerHTML =
    '<canvas id="so-canvas"></canvas>' +
    '<div class="sf-top">' +
      '<div class="sf-roster sf-roster-l" id="sf-roster-l"></div>' +
      '<div class="sf-core">' +
        '<div class="sf-core-alive"><b id="so-alive">0</b><span>в живых</span></div>' +
        '<div class="sf-core-zone"><b id="so-zone-timer">—</b><span id="so-zone-lbl">зона</span></div>' +
        '<div class="sf-zbar"><i id="sf-zone-ring"></i></div>' +   // смужка: скільки лишилось до наступного стискання
      '</div>' +
      '<div class="sf-roster sf-roster-r" id="sf-roster-r"></div>' +
    '</div>' +
    '<div class="sf-feed" id="so-killfeed"></div>' +
    '<div class="sf-announce" id="sf-announce"><div class="sf-ann-k" id="sf-ann-k"></div><div class="sf-ann-n" id="sf-ann-n"></div></div>' +
    '<div class="sf-hero" id="so-focus">' +
      '<div class="sf-hero-av" id="sf-hero-av"></div>' +
      '<div class="sf-hero-main">' +
        '<div class="sf-hero-nick" id="sf-hero-nick"></div>' +
        '<div class="sf-hero-hpw"><div class="sf-hero-hp"><i id="sf-hero-hp"></i><em id="sf-hero-hpg"></em></div><span id="sf-hero-hptxt"></span></div>' +
        '<div class="sf-hero-st"><span>убийства<b id="sf-hero-k">0</b></span><span>урон<b id="sf-hero-d">0</b></span></div>' +
      '</div>' +
    '</div>' +
    '<div class="sf-win" id="so-winner"><div class="sf-win-in">' +
      '<div class="sf-win-av" id="sf-win-av"></div>' +
      '<div class="sf-win-main">' +
        '<div class="sf-win-k">Победитель</div>' +
        '<div class="sf-win-n" id="so-winner-name"></div>' +
        '<div class="sf-win-st"><span>убийства<b id="sf-win-kills">0</b></span><span>урон<b id="sf-win-dmg">0</b></span></div>' +
        '<div class="kp-winfo" id="sf-winfo"></div>' +   // акаунт / фоловінг / саб (winner-card.js)
        '<div class="sf-win-msg" id="sf-win-msg"></div>' +   // відповідь переможця в чаті (app.js kpReplyShow)
      '</div>' +
      '<button class="sf-win-x" id="so-winner-close" type="button">Готово</button>' +
    '</div></div>' +
    '<div class="sf-dock">' +
      '<button class="sf-b" type="button" onclick="rsoFocusNext(-1)" title="Предыдущий боец">PREV</button>' +
      '<div class="sf-cam"><span>камера</span><b id="so-cam-name">авто</b></div>' +
      '<button class="sf-b" type="button" onclick="rsoFocusNext(1)" title="Следующий боец">NEXT</button>' +
      '<i class="sf-sep"></i>' +
      '<button class="sf-b sf-bl" id="so-auto-btn" type="button" onclick="rsoToggleFly()" title="Автокамера">AUTO<span>Авто</span></button>' +
      '<button class="sf-b sf-bl" id="so-overview-btn" type="button" onclick="rsoToggleOverview()" title="Всё поле боя">MAP<span>Поле</span></button>' +
      '<button class="sf-b sf-bl" id="so-fps-btn" type="button" onclick="rsoToggleFps()" title="Глазами бойца (от первого лица)">FPS<span>От лица</span></button>' +
      '<button class="sf-b sf-bl" id="so-speed-btn" type="button" title="Скорость">SPEED<span id="sf-speed-v">×1</span></button>' +
    '</div>' +
    '<div class="sf-xh" id="sf-xh"><i></i><i></i><i></i><i></i><u></u></div><div class="sf-hitm" id="sf-hitm"><i></i><i></i><i></i><i></i></div>' +   // приціл у режимі «від першої особи»
    // «прогулянка по острову» (лише локально): патрони, підказки клавіш, кнопки ботів
    '<div class="sf-ammo" id="sf-ammo"><b id="sf-ammo-n">30</b><span>/ ' + 30 + '</span><em>перезарядка</em></div>' +
    '<div class="sf-sbx" id="sf-sbx">' +
      '<div class="sf-sbx-keys"><em>Прогулка по острову</em><span><b>WASD</b>бег</span><span><b>Shift</b>спринт</span><span><b>Пробел</b>прыжок</span><span><b>C</b>присесть</span><span><b>ЛКМ</b>огонь</span><span><b>ПКМ</b>прицел</span><span><b>R</b>перезарядка</span><span><b>G</b>граната</span><span><b>B / N</b>+1 / +5 ботов</span><span><b>K</b>убрать ботов</span><span><b>Esc</b>курсор</span><span class="sf-sbx-fr"><b>Края</b>поворот камеры</span></div>' +
      '<div class="sf-sbx-bar">' +
        '<button class="sf-b sf-bl" id="sf-sbx-b1" type="button"><span>+1 бот</span><kbd>B</kbd></button>' +
        '<button class="sf-b sf-bl" id="sf-sbx-b5" type="button"><span>+5 ботов</span><kbd>N</kbd></button>' +
        '<button class="sf-b sf-bl" id="sf-sbx-clr" type="button"><span>Убрать ботов</span><kbd>K</kbd></button>' +
        '<button class="sf-b sf-bl" id="sf-sbx-exit" type="button"><span>Выйти</span></button>' +
      '</div>' +
    '</div>' +
    '<div class="sf-lockhint">Кликни по экрану — мышь будет управлять обзором</div>' +
    '<div class="sf-count" id="so-countdown"></div>' +
    '<div class="sf-mp" id="sf-mp"></div>' +   // мультиплеєр: посилання для фіналістів, хто зайшов, «СТАРТ»
    '<div class="sf-load" id="so-load"><div class="sf-load-ring"></div><span>Готовим финал…</span></div>';
  root.querySelectorAll('.sf-b').forEach(b => { const k = b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild.textContent : ''; if (SF_ICO[k]) { b.firstChild.remove(); b.insertAdjacentHTML('afterbegin', SF_ICO[k]); } });
  document.getElementById('so-winner-close').onclick = () => stop();
  $('sf-sbx-b1').onclick = () => sbxAddBots(1); $('sf-sbx-b5').onclick = () => sbxAddBots(5); $('sf-sbx-clr').onclick = () => sbxClearBots(); $('sf-sbx-exit').onclick = () => stop();
  document.getElementById('so-speed-btn').onclick = () => { if (!G) return; G.speed = G.speed === 1 ? 2 : 1; document.getElementById('sf-speed-v').textContent = '×' + G.speed; };
  // клік по портрету — камера на цього бійця
  ['sf-roster-l', 'sf-roster-r'].forEach(id => document.getElementById(id).addEventListener('click', e => {
    const el = e.target.closest('.sf-pt'); if (!el || !G) return;
    const f = G.fighters[+el.dataset.i]; if (!f) return;
    G.cam.focus = f; G.cam.manual = true; G.cam.mode = 'follow';
  }));
  return root;
}
const SF_ICO = { FPS: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/></svg>', PREV: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', NEXT: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>', AUTO: '<svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>', MAP: '<svg viewBox="0 0 24 24"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/></svg>', SPEED: '<svg viewBox="0 0 24 24"><path d="M4 6l7 6-7 6zM13 6l7 6-7 6z"/></svg>' };
const $ = id => document.getElementById(id);

// ── світ: фінал іде прямо на острові лобі (та сама сцена й рендерер), у місці, де закінчилась зона ──
const S_SOLD = 1.0;                // масштаб солдата
let AR = 21;                       // радіус поля бою навколо центру (у «прогулянці» — увесь острів)
const HUMAN_OUT = 24;              // живий гравець може вибігти за поле бою на стільки метрів (далі — лише зона, що б'є), боти лишаються на полі
let CX = 0, CZ = 0;                // центр поля бою (світові координати острова)
function ground(x, z) { return typeof rlGround === 'function' ? Math.max(rlGround(x, z), -0.3) : 0; }   // у воді — по поверхні, як у лобі
// прохідність острова (мости, каміння, вода вбрід) — спільний модуль BR3.Walk, один на острів
function WK() { return RV.walk || (RV.walk = new BR3.Walk(RV.isl)); }
function navH(x, z) { return Math.max(ground(x, z), WK().deck(x, z)); }   // для ботів: земля або настил моста
function areaD(x, z) { return Math.hypot(x - CX, z - CZ); }
function ringTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 30, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.62, 'rgba(255,255,255,0.18)'); g.addColorStop(0.78, 'rgba(255,255,255,1)');
  g.addColorStop(0.86, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.beginPath(); x.arc(64, 64, 63, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}
function soldierMat(col) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, skinning: true });
  m.userData.tint = { value: col.clone() };
  m.onBeforeCompile = sh => {
    sh.uniforms.uTint = m.userData.tint;
    sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
  };
  m.customProgramCacheKey = () => 'br-soldier';
  return m;
}
// межі моделей набору (для колайдерів) — один раз на прототип
const PROTO_BOX = {};
function protoBox(key) {
  if (PROTO_BOX[key]) return PROTO_BOX[key];
  const b = new THREE.Box3();
  for (const part of (RV.protos[key] || [])) { if (!part.geo.boundingBox) part.geo.computeBoundingBox(); b.union(part.geo.boundingBox.clone().applyMatrix4(part.local)); }
  return (PROTO_BOX[key] = b);
}
function initWorld() {
  if (W) return W.ready;
  if (typeof RV === 'undefined' || !RV.ready) return Promise.resolve(false);
  W = {};
  W.ready = BR3.loadKit().then(kit => {
    const scene = RV.scene;
    W.R = RV.R; W.scene = scene;
    W.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);
    W.wall = BR3.zoneWall(); W.wall.visible = false; scene.add(W.wall);
    W.fx = new BR3.Fx(scene, ground);
    W.labels = new BR3.Labels($('royale-shootout'));
    W.planks = new BR3.Debris(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xc58a4a }), 260, ground);
    { const nm = BR3.nadeModel(); W.nadeGeo = nm.geo; W.nadeMat = nm.mat; W.nadeS = 1.15; }   // власна «лимонка» (brcore.js)
    W.crownGeo = kit.geo.Crown; W.crownMat = BR3.tintMat();
    W.chuteGeo = kit.geo.Chute;
    W.soldier = RV.soldier; W.clips = RV.clips;
    W.rings = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.0, 2.0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex(), transparent: true, depthWrite: false, toneMapped: false }), 128);
    for (let i = 0; i < 128; i++) W.rings.setColorAt(i, new THREE.Color(1, 1, 1));
    W.rings.count = 0; W.rings.frustumCulled = false; W.rings.renderOrder = 2; scene.add(W.rings);
    W.spot = new THREE.SpotLight(0xfff0c0, 0, 40, 0.42, 0.5, 1.2); scene.add(W.spot); scene.add(W.spot.target);
    W.crateInst = []; W.barrelInst = [];
    window.addEventListener('resize', resize);
    BR3.sndInit();
    return true;
  }).catch(e => { console.warn('[final] не вдалося підготувати фінал', e); W = null; return false; });
  return W.ready;
}
// інстанси ящиків/бочок, розкиданих по полю бою
function makeInst(key, list) {
  const out = [], q = new THREE.Quaternion(), sv = new THREE.Vector3(), v = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const part of RV.protos[key] || []) {
    const im = new THREE.InstancedMesh(part.geo, part.mat, Math.max(1, list.length)); im.castShadow = true; im.receiveShadow = true;
    const base = list.map((p, i) => { q.setFromAxisAngle(Y, p.rot); sv.set(p.s, p.s, p.s); v.set(p.x, p.y, p.z); const mm = new THREE.Matrix4().compose(v, q, sv).multiply(part.local); im.setMatrixAt(i, mm); return mm; });
    im.count = list.length; W.scene.add(im); out.push({ im, base });
  }
  return out;
}
function dropInst(list) { for (const p of list) W.scene.remove(p.im); }
function setInstVisible(list, i, on) {
  for (const p of list) { p.im.setMatrixAt(i, on ? p.base[i] : BR3.ZERO); p.im.instanceMatrix.needsUpdate = true; }
}
// солдат бійця: клон зі скелетом, власний міксер і колір форми
function addSoldier(f) {
  const o = THREE.SkeletonUtils.clone(W.soldier.scene);
  const uni = new THREE.Color().setHSL(BR3.hue(f.nick) / 360, 0.85, 0.36);
  f.mat = soldierMat(uni);
  o.traverse(n => { if (n.isMesh) { n.material = f.mat; n.castShadow = true; n.frustumCulled = false; } if (n.isBone && n.name === 'Head') f.head = n; });
  o.scale.setScalar(S_SOLD);
  W.scene.add(o); f.obj = o; f.mixer = new THREE.AnimationMixer(o);
  const cm = soldierMat(uni); cm.side = THREE.DoubleSide; cm.skinning = false;
  f.chuteMesh = new THREE.Mesh(W.chuteGeo, cm); f.chuteMesh.position.set(0, 1.55, 0); f.chuteMesh.scale.setScalar(0.01); o.add(f.chuteMesh);
}
function play(f, name, once) {
  const clip = W.clips[name]; if (!clip || f.actName === name) return;
  const a = f.mixer.clipAction(clip);
  a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); a.clampWhenFinished = !!once;
  if (f.act) a.crossFadeFrom(f.act, 0.15, false);
  a.play(); f.act = a; f.actName = name;
}
function removeSoldier(f) { if (f.obj) { W.scene.remove(f.obj); f.mixer.stopAllAction(); f.mat.dispose(); f.obj = null; } }
function resize() {
  if (!W || !W.R) return;
  const w = RV.w || window.innerWidth, h = RV.h || window.innerHeight;   // рендер — у полотно лобі (воно на весь екран)
  W.camera.aspect = w / h; W.camera.updateProjectionMatrix();
  const root = $('royale-shootout'); W.labels.resize(root.clientWidth || w, root.clientHeight || h);
}

// ── колайдери та навігація ──
function buildBoxes() {
  G.boxes = [];
  const wk = WK();
  for (const p of RV.place) {
    const [key, x, y, z, rot, s] = p;
    if (areaD(x, z) > AR + HUMAN_OUT + 10) continue;   // стіни й дерева — і там, куди може вибігти гравець
    const gy = ground(x, z), kd = wk.kind(key);   // тип колайдера: island3.json (kinds) + назви старого набору
    if (kd === 'tree') { G.boxes.push({ t: 'wall', x, z, w: 0.8, d: 0.8, ax: 0.4, az: 0.4, h: gy + 3.2, dead: false, hp: 1e9 }); continue; }
    if (!kd || kd === 'deck') continue;   // мости й пірс — не перешкода, а поверхня (BR3.Walk)
    const b = protoBox(key), c = Math.cos(rot), sn = Math.sin(rot);
    if (b.isEmpty()) continue;   // моделі немає в наборі (нема чого обходити) — інакше коробка з NaN «з'їдала» координати ботів
    if (kd === 'wall') {
      // будинок, намет, вежа: коробка повернута разом із моделлю — без «невидимих кутів» довкола
      const lx = (b.min.x + b.max.x) / 2, lz = (b.min.z + b.max.z) / 2, w = (b.max.x - b.min.x) * s * 0.9, d = (b.max.z - b.min.z) * s * 0.9;
      G.boxes.push({ t: 'wall', x: x + (lx * c + lz * sn) * s, z: z + (-lx * sn + lz * c) * s, w, d, c, sn, rot,
        ax: (Math.abs(c) * w + Math.abs(sn) * d) / 2, az: (Math.abs(sn) * w + Math.abs(c) * d) / 2, h: y + b.max.y * s, dead: false, hp: 1e9 });
      continue;
    }
    // каміння й низькі предмети: гравці ходять по карті висот самої моделі (soft), а ця коробка лишається ботам — для обходу, укриттів і куль
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const cx of [b.min.x, b.max.x]) for (const cz of [b.min.z, b.max.z]) {
      const wx = x + (cx * c + cz * sn) * s, wz = z + (-cx * sn + cz * c) * s;
      x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
    }
    const hh = (b.max.y - b.min.y) * s, type = kd === 'rock' ? (hh > 1.4 ? 'wall' : 'low') : kd;
    G.boxes.push({ t: type, soft: true, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: (x1 - x0) * 0.8, d: (z1 - z0) * 0.8, ax: (x1 - x0) * 0.4, az: (z1 - z0) * 0.4, h: y + b.max.y * s, dead: false, hp: 1e9 });
  }
  // розкидані ящики й бочки
  G.crates.forEach((c, i) => G.boxes.push({ t: 'crate', id: i, x: c.x, z: c.z, w: 0.78 * c.s, d: 0.78 * c.s, ax: 0.5 * c.s, az: 0.5 * c.s, h: c.y + 0.79 * c.s, dead: false, hp: 70 }));
  G.barrels.forEach((c, i) => G.boxes.push({ t: 'barrel', id: i, x: c.x, z: c.z, w: 0.95, d: 0.95, ax: 0.475, az: 0.475, h: c.y + 1.2, dead: false, hp: 22 }));
  G.crateBox = {}; G.barrelBox = {};
  for (const b of G.boxes) { if (b.t === 'crate') G.crateBox[b.id] = b; if (b.t === 'barrel') G.barrelBox[b.id] = b; }
  buildNav();
}
let NN = 52, NOFF = 26;   // сітка навігації: клітинка 1 м, NN = 2·NOFF (у «прогулянці» — на весь острів)
const NAV4 = [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]];
function buildNav() {
  const g = new Uint8Array(NN * NN), wk = WK();
  for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
    const x = CX + i - NOFF + 0.5, z = CZ + j - NOFF + 0.5;
    if (areaD(x, z) > AR) { g[j * NN + i] = 1; continue; }
    const h = navH(x, z);
    // вода й круті схили (скелі плато, бік моста) — непрохідні; по настилу боти ходять (з берега на колоду — уступ до ~1 м)
    let bad = h < 0.3;
    if (!bad) { const dk = wk.deck(x, z) > -1e8; for (const [ox, oz] of NAV4) { const hn = navH(x + ox, z + oz); if (Math.abs(hn - h) > (dk || wk.deck(x + ox, z + oz) > -1e8 ? 1.05 : 0.75)) { bad = true; break; } } }
    if (bad) { g[j * NN + i] = 1; continue; }
  }
  // перешкоди — растром по клітинках, які коробка накриває (а не «кожна клітинка × кожна коробка»: сітка буває на весь острів)
  for (const b of G.boxes) {
    if (b.dead) continue;
    const hw = b.ax + 0.45, hd = b.az + 0.45;
    const i0 = Math.max(0, Math.floor(b.x - hw - CX + NOFF - 0.5) + 1), i1 = Math.min(NN - 1, Math.ceil(b.x + hw - CX + NOFF - 0.5) - 1);
    const j0 = Math.max(0, Math.floor(b.z - hd - CZ + NOFF - 0.5) + 1), j1 = Math.min(NN - 1, Math.ceil(b.z + hd - CZ + NOFF - 0.5) - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (b.c !== undefined) {   // повернута коробка: клітинка зайнята, лише якщо її центр справді в коробці
        const ex = CX + i - NOFF + 0.5 - b.x, ez = CZ + j - NOFF + 0.5 - b.z;
        if (Math.abs(ex * b.c - ez * b.sn) > b.w / 2 + 0.45 || Math.abs(ex * b.sn + ez * b.c) > b.d / 2 + 0.45) continue;
      }
      g[j * NN + i] = 1;
    }
  }
  // лишаємо тільки найбільшу зв'язну ділянку: плато за скелями чи закуток, куди не дійти, — «закрито»,
  // інакше хтось там стоїть недосяжний, а зона з'їдає решту (фінал, де одного «ніяк не перемогти»)
  const comp = new Int32Array(NN * NN).fill(-1), q = new Int32Array(NN * NN);
  let bestC = -1, bestN = 0, cid = 0;
  for (let s0 = 0; s0 < NN * NN; s0++) {
    if (g[s0] || comp[s0] >= 0) continue;
    let h = 0, t = 0, n = 0; q[t++] = s0; comp[s0] = cid;
    while (h < t) {
      const m = q[h++], ci = m % NN, cj = (m / NN) | 0; n++;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue; const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= NN || j >= NN) continue;
        const k = j * NN + i; if (g[k] || comp[k] >= 0) continue;
        if (di && dj && (g[cj * NN + i] || g[j * NN + ci])) continue;
        comp[k] = cid; q[t++] = k;
      }
    }
    if (n > bestN) { bestN = n; bestC = cid; }
    cid++;
  }
  for (let k = 0; k < NN * NN; k++) if (!g[k] && comp[k] !== bestC) g[k] = 1;
  G.nav = g;
}
// найближча прохідна точка (для центру зони й цілей, що опинились «у скелі»)
function nearFree(x, z) {
  if (cellFree(x, z)) return { x, z };
  for (let r = 1; r < 30; r++) for (let k = 0; k < 8 * r; k++) {
    const a = k / (8 * r) * TAU, px = x + Math.cos(a) * r * 0.7, pz = z + Math.sin(a) * r * 0.7;
    if (cellFree(px, pz)) return { x: Math.floor(px - CX + NOFF) - NOFF + CX + 0.5, z: Math.floor(pz - CZ + NOFF) - NOFF + CZ + 0.5 };
  }
  return { x: CX, z: CZ };
}
function cellFree(x, z) { const i = Math.floor(x - CX + NOFF), j = Math.floor(z - CZ + NOFF); return i >= 0 && j >= 0 && i < NN && j < NN && !G.nav[j * NN + i]; }
function findPath(x0, z0, x1, z1) {
  const nav = G.nav; let si = Math.floor(x0 - CX + NOFF), sj = Math.floor(z0 - CZ + NOFF), ti = Math.floor(x1 - CX + NOFF), tj = Math.floor(z1 - CZ + NOFF);
  ti = clamp(ti, 0, NN - 1); tj = clamp(tj, 0, NN - 1); si = clamp(si, 0, NN - 1); sj = clamp(sj, 0, NN - 1);
  if (nav[tj * NN + ti]) { // ціль у перешкоді — найближча вільна клітинка
    let best = -1, bd = 1e9;
    for (let r = 1; r < 6 && best < 0; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = ti + di, j = tj + dj; if (i < 0 || j < 0 || i >= NN || j >= NN || nav[j * NN + i]) continue;
      const d = di * di + dj * dj; if (d < bd) { bd = d; best = j * NN + i; }
    }
    if (best < 0) return null; ti = best % NN; tj = (best / NN) | 0;
  }
  const S = sj * NN + si, T = tj * NN + ti;
  const gs = new Float32Array(NN * NN).fill(1e9), from = new Int32Array(NN * NN).fill(-1), closed = new Uint8Array(NN * NN);
  const heap = [], push = (n, f) => { heap.push([f, n]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  gs[S] = 0; push(S, 0); let it = 0;
  while (heap.length && it++ < (NN > 60 ? 16000 : 5000)) {
    const [, n] = pop(); if (n === T) break; if (closed[n]) continue; closed[n] = 1;
    const ci = n % NN, cj = (n / NN) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= NN || j >= NN) continue;
      const m = j * NN + i; if (nav[m] && m !== S) continue;
      if (di && dj && (nav[cj * NN + i] || nav[j * NN + ci])) continue;
      const ng = gs[n] + (di && dj ? 1.414 : 1); if (ng < gs[m]) { gs[m] = ng; from[m] = n; push(m, ng + Math.hypot(ti - i, tj - j)); }
    }
  }
  if (from[T] < 0 && T !== S) return null;
  const pts = []; let n = T; while (n !== S && n >= 0) { pts.push({ x: CX + (n % NN) - NOFF + 0.5, z: CZ + ((n / NN) | 0) - NOFF + 0.5 }); n = from[n]; }
  pts.reverse();
  // згладжування: пропускаємо точки, до яких видно напряму
  const out = []; let ax = x0, az = z0, k = 0;
  while (k < pts.length) { let far = k; for (let m = Math.min(pts.length - 1, k + 8); m > k; m--) if (walkClear(ax, az, pts[m].x, pts[m].z)) { far = m; break; } out.push(pts[far]); ax = pts[far].x; az = pts[far].z; k = far + 1; }
  return out;
}
function walkClear(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.4);
  for (let i = 1; i <= n; i++) { const t = i / n; if (!cellFree(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false; }
  return true;
}
// промінь (x0,y0,z0)→(x1,y1,z1) проти AABB-коробок; повертає перший блокер {b,t}
function SH() { return RV.shots || (RV.shots = new BR3.Shots(RV.isl)); }
const PROP_HIT = { t: 'prop' };
// точний промінь кулі гравця: моделі острова — по їхніх трикутниках (BR3.Shots), розкидані ящики й бочки — коробками
function rayFine(x0, y0, z0, x1, y1, z1) {
  const d = rayHit(x0, y0, z0, x1, y1, z1, false, true), u = SH().cast(x0, y0, z0, x1, y1, z1);
  if (d && d.t <= u) return d;
  return u < 1 ? { b: PROP_HIT, t: u } : null;
}
function losFine(a, b) { return !rayFine(a.x, eyeY(a), a.z, b.x, chestY(b), b.z) && !terrainHit(a.x, eyeY(a), a.z, b.x, chestY(b), b.z); }
function rayHit(x0, y0, z0, x1, y1, z1, skipLow, dyn) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0; let best = null;
  const mnx = Math.min(x0, x1), mxx = Math.max(x0, x1), mnz = Math.min(z0, z1), mxz = Math.max(z0, z1);
  for (const b of G.boxes) {
    if (b.dead || b.deco) continue;
    if (dyn && b.t !== 'crate' && b.t !== 'barrel') continue;   // лише рухоме: решту рахує точний промінь
    if (b.x + b.ax < mnx || b.x - b.ax > mxx || b.z + b.az < mnz || b.z - b.az > mxz) continue;   // коробка осторонь відрізка
    if (skipLow && b.t === 'low') continue;
    // камінь, на якому стоїть стрілець або ціль (гравці ходять по каменях), пострілу не заважає
    if (b.soft && ((Math.abs(x0 - b.x) < b.ax + 0.3 && Math.abs(z0 - b.z) < b.az + 0.3) || (Math.abs(x1 - b.x) < b.ax + 0.3 && Math.abs(z1 - b.z) < b.az + 0.3))) continue;
    let tmin = 0, tmax = 1, ox = x0 - b.x, oz = z0 - b.z, rx = dx, rz = dz;
    if (b.c !== undefined) { ox = (x0 - b.x) * b.c - (z0 - b.z) * b.sn; oz = (x0 - b.x) * b.sn + (z0 - b.z) * b.c; rx = dx * b.c - dz * b.sn; rz = dx * b.sn + dz * b.c; }
    const ax = [[ox, rx, -b.w / 2, b.w / 2], [oz, rz, -b.d / 2, b.d / 2], [y0, dy, 0, b.h]];
    let ok = true;
    for (const [o, d, lo, hi] of ax) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let t1 = (lo - o) / d, t2 = (hi - o) / d; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) { ok = false; break; }
    }
    if (ok && (!best || tmin < best.t)) best = { b, t: tmin };
  }
  return best;
}
function eyeY(f) { return (f.y || 0) + (f.crouch ? 1.0 : 1.5); }
function chestY(f) { return (f.y || 0) + (f.crouch ? 0.75 : 1.25); }
function terrainHit(x0, y0, z0, x1, y1, z1) {
  const n = Math.max(4, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2));
  for (let k = 1; k < n; k++) { const u = k / n; if (y0 + (y1 - y0) * u < ground(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u) - 0.05) return true; }
  return false;
}
function losTo(a, b) { return !rayHit(a.x, eyeY(a), a.z, b.x, chestY(b), b.z) && !terrainHit(a.x, eyeY(a), a.z, b.x, chestY(b), b.z); }

// ── старт ──
function start(finalists, opts) {
  opts = opts || {};
  const root = ensureDom();
  root.classList.add('visible', 'sf-island'); root.classList.toggle('sf-sbx-on', !!opts.sandbox);
  const lobby = document.getElementById('royale-overlay'); if (lobby) lobby.classList.add('rl-final-on');
  $('so-alive').nextElementSibling.textContent = opts.sandbox ? 'ботов' : 'в живых';
  $('so-winner').classList.remove('show'); $('so-load').classList.add('show');
  $('so-killfeed').innerHTML = ''; $('so-countdown').textContent = ''; $('sf-win-msg').innerHTML = '';
  seedRng();
  initWorld().then(ok => {
    if (!ok) { $('so-load').querySelector('span').textContent = 'Не удалось подготовить финал — обнови страницу'; return; }
    resize();
    setup(finalists, opts);
    $('so-load').classList.remove('show');
    if (opts.sandbox) sbxBegin();
    else mpOpenLobby();   // фіналісти можуть зайти й грати самі; «СТАРТ» — стрімер
    lastT = performance.now();
    if (!raf) raf = requestAnimationFrame(loop);
  });
}
// лобі на час фіналу: ховаємо його бійців, кола, стіну й прожектор (сцена спільна)
function lobbyHide(on) {
  if (typeof RV === 'undefined' || !RV.ready) return;
  RV.list.forEach(v => { if (v.obj) v.obj.visible = !on; });
  RV.rings.visible = !on; if (on) { RV.wall.visible = false; RV.spot.intensity = 0; RV.plane.visible = false; }
}
function setup(finalists, opts) {
  // прибрати попередній бій
  W.fx.clear(); W.planks.clear();
  if (G && G.nades) G.nades.forEach(n => W.scene.remove(n.mesh));
  if (G && G.fighters) G.fighters.forEach(removeSoldier);
  dropInst(W.crateInst); dropInst(W.barrelInst);
  CX = opts.center ? opts.center.x : 0; CZ = opts.center ? opts.center.z : 0;
  AR = opts.sandbox ? 116 : 21; NOFF = opts.sandbox ? 118 : 26; NN = NOFF * 2;
  // центр — на суші й подалі від краю острова
  for (let k = 0; k < 40 && (ground(CX, CZ) < 0.6 || Math.hypot(CX, CZ) > RL_HALF - 8); k++) { CX *= 0.9; CZ *= 0.9; }
  lobbyHide(true);
  if (RV.L) BR3.focusSun(RV.L.sun, CX, CZ, 48);   // різкі тіні на полі бою (у лобі тінь накриває весь острів)
  G = { t: 0, phase: 'intro', fighters: [], nades: [], boxes: null, onWinner: opts.onWinner || null, winner: null, cam: { mode: 'intro', focus: null, manual: false, sw: 0, pos: V3(), look: V3(), ready: false },
    zone: null, zoneNext: 0, zoneStage: 0, slow: 1, slowT: 0, speed: 1, feed: [], killcam: null, fightT: 0, crates: [], barrels: [], sandbox: !!opts.sandbox };
  $('sf-speed-v').textContent = '×1'; G.firstBlood = false; G.annT = 0; G.rosterT = 0; $('sf-announce').classList.remove('show');
  // перешкоди острова (без ящиків/бочок) — щоб знайти вільні місця під реквізит і бійців
  buildBoxes();
  const freeSpot = (rMin, rMax, pad) => { for (let k = 0; k < 80; k++) { const a = rnd() * TAU, r = rMin + rnd() * (rMax - rMin), x = CX + Math.cos(a) * r, z = CZ + Math.sin(a) * r;
    if (!cellFree(x, z) || !cellFree(x + pad, z) || !cellFree(x - pad, z) || !cellFree(x, z + pad) || !cellFree(x, z - pad)) continue; return { x, z }; } return null; };
  // ящики — не один в одному: між ними щонайменше 3 м; бочок немає (стрімер попросив прибрати)
  for (let k = 0; k < (G.sandbox ? 30 : 9); k++) {
    let p = null;
    for (let t = 0; t < 12 && !p; t++) { const q = freeSpot(3, AR - 3, 1.2); if (q && G.crates.every(c => Math.hypot(c.x - q.x, c.z - q.z) > 3.0)) p = q; }
    if (p) G.crates.push({ x: p.x, z: p.z, y: ground(p.x, p.z) - 0.02, rot: rnd() < 0.5 ? 0 : Math.PI / 2, s: 1.6 });
  }
  W.crateInst = makeInst('L_crate', G.crates); W.barrelInst = makeInst('L_barrel', G.barrels);
  buildBoxes();   // тепер разом із ящиками й бочками
  // бійці — рівномірно по колу арени, кожен на вільному місці, по змозі за укриттям від інших:
  // на старті ніхто не стоїть «лоб у лоб» навпроти суперника
  const spawns = [], a0 = rnd() * TAU, nF = finalists.length;
  finalists.forEach((fz, i) => {
    let x = CX, z = CZ, bestS = -1e9;
    if (G.sandbox) { const c = nearFree(opts.spawn ? opts.spawn.x : 0, opts.spawn ? opts.spawn.z : 0); x = c.x; z = c.z; }   // «прогулянка»: стартуємо там, куди дивилась камера лобі
    else for (let t = 0; t < 26; t++) {
      const a = a0 + i / nF * TAU + (rnd() - 0.5) * (TAU / nF) * 0.6, r = AR - 3 - rnd() * 9, cx = CX + Math.cos(a) * r, cz = CZ + Math.sin(a) * r;
      if (!cellFree(cx, cz)) continue;
      let sc = 0;
      for (const p of spawns) {
        const d = Math.hypot(p.x - cx, p.z - cz);
        sc += Math.min(d, 26) * 0.15;
        if (d < 40 && !rayHit(cx, 1.5, cz, p.x, 1.25, p.z) ) sc -= 6;   // бачать одне одного — гірше
      }
      if (sc > bestS) { bestS = sc; x = cx; z = cz; }
    }
    spawns.push({ x, z });
    newFighter(fz, x, z, Math.atan2(CX - x, CZ - z));
  });
  // камера стартує з кадру лобі й з'їжджає до місця бою
  G.cam.pos.copy(RV.camera.position); G.cam.look.set(RV.cam.x, 1, RV.cam.z); G.cam.ready = true;
  G.cam.focus = G.fighters[0];
  renderFeed();
}
function newFighter(fz, x, z, yaw) {
    const hp = clamp(fz.startHP || 100, 10, 100);
    const f = { nick: fz.nick, src: fz, x, z, y: ground(x, z), yaw, s: 1, mode: 'stand', chute: 0, ph: rnd() * 6, aim: 0, pitch: 0, col: BR3.colorOf(fz.nick),
      hp, maxhp: 100, alive: true, kills: 0, dmg: 0, path: null, pi: 0, think: rnd() * 0.5, fireCd: 1 + rnd(), burst: 3, nadeCd: 6 + rnd() * 6, nades: 1, crouch: false, strafeT: 0, aimHoldT: 0,
      vx: 0, vz: 0, target: null, heat: 0, landDelay: 0, lastSeen: null, coverT: 0, strafe: rnd() < 0.5 ? 1 : -1,
      yawV: 0, reactT: 0, aimOff: 0, aimOffP: 0, errGoal: 0, errGoalP: 0, errT: 0, onAim: 0, holdT: 0.1, engaged: false, tgx: 0, tgz: 0 };
    addSoldier(f); G.fighters.push(f);
    return f;
}

// ── цикл ──
function loop() {
  raf = 0;
  if (!G || !W) return;
  const root = $('royale-shootout'); if (!root.classList.contains('visible')) return;
  const now = performance.now(); let rdt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const dt = rdt * G.slow * G.speed;
  step(dt, rdt);
  if (RV.isl) RV.isl.step(rdt, W.camera);   // небо за камерою, вітряк, човни
  W.R.render(W.scene, W.camera);   // полотно лобі
  if (G.cam.fpsNow) vmDraw(rdt);
  drawLabels();
  raf = requestAnimationFrame(loop);
}
function alive() { return G.fighters.filter(f => f.alive); }
function step(dt, rdt) {
  G.t += dt; BR3.ZU.uTime.value += dt;
  // уповільнення: повертаємось до 1 після кіно-моменту
  if (G.slowT > 0) { G.slowT -= rdt; if (G.slowT <= 0) G.slow = 1; }
  if (G.phase === 'intro') intro(dt);
  else if (G.phase === 'count') countdown(dt);
  else if (G.phase === 'fight') fight(dt);
  else if (G.phase === 'outro') outro(dt);
  // зона
  if (G.zone) {
    const Z = G.zone; if (Z.anim) { Z.anim.t += dt; const k = clamp(Z.anim.t / Z.anim.d, 0, 1), e = k * k * (3 - 2 * k); Z.r = Z.anim.r0 + (Z.anim.r1 - Z.anim.r0) * e; Z.x = Z.anim.x0 + (Z.anim.x1 - Z.anim.x0) * e; Z.z = Z.anim.z0 + (Z.anim.z1 - Z.anim.z0) * e; if (k >= 1) Z.anim = null; }
    BR3.ZU.uZone.value.set(Z.x, Z.z, Z.r, 1); W.wall.visible = true; W.wall.position.set(Z.x, -1, Z.z); W.wall.scale.set(Z.r, 22, Z.r);
  } else { BR3.ZU.uZone.value.w = 0; W.wall.visible = false; }
  BR3.ZU.uRed.value.w = 0; BR3.ZU.uZoneSq.value = 0; BR3.ZU.uGrid.value = 0;   // у фіналі зона кругла, без сітки лобі (лобі поверне своє)
  // бійці
  let ri = 0;
  for (const f of G.fighters) {
    animate(f, dt);
    if ((f.alive || G.t - f.diedT < 1.2) && !(G.cam.fpsNow && f === G.cam.fpsOf)) {
      const gy = ground(f.x, f.z) + 0.08, sc = f.alive ? (f.mode === 'chute' ? 0.6 + 0.4 * Math.sin(G.t * 6) : 1) : 1 - (G.t - f.diedT) / 1.2;
      _rm.compose(_rv.set(f.x, gy, f.z), _rq, _rSc.set(sc, 1, sc)); W.rings.setMatrixAt(ri, _rm); W.rings.setColorAt(ri, f.alive ? f.col : BR3.C.red); ri++;
    }
  }
  W.rings.count = ri; W.rings.instanceMatrix.needsUpdate = true; if (W.rings.instanceColor) W.rings.instanceColor.needsUpdate = true;
  stepNades(dt);
  W.fx.step(dt, W.camera); W.planks.step(dt);
  camera(rdt, dt);
  hud();
  mpState(rdt);
}

const _rm = new THREE.Matrix4(), _rv = new THREE.Vector3(), _rq = new THREE.Quaternion(), _rSc = new THREE.Vector3();
// анімація й тіло бійця
function animate(f, dt) {
  if (!f.obj) return;
  if (!f.alive) {
    play(f, 'Death', true);
    if (f.air) {
      f.vy -= 30 * dt; f.x += f.vx * dt; f.z += f.vz * dt; f.y += f.vy * dt;
      const od = areaD(f.x, f.z); if (od > AR + 4) { f.x = CX + (f.x - CX) / od * (AR + 4); f.z = CZ + (f.z - CZ) / od * (AR + 4); }
      const gy = ground(f.x, f.z);
      if (f.y <= gy) { f.y = gy; if (f.vy < -6) { f.vy = -f.vy * 0.25; f.vx *= 0.5; f.vz *= 0.5; W.fx.dust(new THREE.Vector3(f.x, gy, f.z), 0.5); } else { f.air = false; f.vy = 0; } }
    }
  } else if (f.mode === 'chute') play(f, 'Wave');
  else if (f.mode === 'win') play(f, 'Wave');
  else if (f.hitReactT > 0) { f.hitReactT -= dt; play(f, 'HitReact', true); }
  else {
    const armed = (f.target && f.target.alive) || G.t < (f.aimHoldT || 0);
    if (f.moving) play(f, armed && !f.turnRun ? 'Run_Shoot' : 'Run_Gun');
    else play(f, armed ? 'Idle_Shoot' : 'Idle');
  }
  // ноги — у темпі руху: без «ковзання» на повільному кроці й без «тупцювання» на бігу
  if (f.act && f.alive) { const sp = Math.hypot(f.vx || 0, f.vz || 0); f.act.timeScale = f.moving && f.actName !== 'HitReact' ? clamp(sp / 4.6, 0.55, 1.45) : 1; }
  f.mixer.update(dt);
  f.obj.position.set(f.x, f.y + (f.human && f.jy > 0 ? f.jy : 0), f.z); f.obj.rotation.set(0, f.yaw, 0);
  f.cs = (f.cs || 1) + ((f.human && f.crouch ? 0.7 : 1) - (f.cs || 1)) * Math.min(1, dt * 12); f.obj.scale.set(S_SOLD, S_SOLD * f.cs, S_SOLD);
  // смикання від влучання: відкид на ~15 см за напрямом кулі, нахил назад і червоний спалах
  if (f.jolt > 0) {
    const k = f.jolt / 0.22; f.jolt -= dt;
    f.obj.position.x += (f.joltX || 0) * 0.16 * k; f.obj.position.z += (f.joltZ || 0) * 0.16 * k; f.obj.rotateX(-0.28 * k);
    if (f.mat && f.mat.emissive) f.mat.emissive.setRGB(0.55 * k, 0.05 * k, 0.05 * k);
  } else if (f.mat && f.mat.emissive && f.mat.emissive.r > 0) f.mat.emissive.setRGB(0, 0, 0);
  if (f.chuteMesh) {
    const want = f.mode === 'chute' && G.t >= f.landDelay ? 1 : 0, c = f.chuteMesh.scale.x + (want - f.chuteMesh.scale.x) * Math.min(1, dt * 4);
    f.chuteMesh.scale.setScalar(Math.max(0.001, c)); f.chuteMesh.visible = c > 0.02;
  }
  if (f.crown && !f.crownMesh && f.head) { f.crownMesh = new THREE.Mesh(W.crownGeo, W.crownMat); f.crownMesh.position.set(0, 0.6, 0); f.crownMesh.scale.setScalar(1.0); f.head.add(f.crownMesh); }
}
// дуло: перед бійцем, на висоті плеча
function fpView(f) { return !!(G && G.cam.fpsNow && G.cam.fpsOf === f); }
function muzzleFx(f, pos, dir) { if (fpView(f)) return; W.fx.muzzle(pos, dir); }   // від першої особи спалах — на зброї в руках (vmDraw), а не куля світла перед очима
function muzzle(f, out) {
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  if (fpView(f)) {
    const C = G.cam, cp = Math.cos(C.fp), sy = Math.sin(C.fy), cy = Math.cos(C.fy), k = 0.17 * (1 - (VM && VM.ads || 0));
    return out.set(f.x + sy * cp * 0.9 - cy * k, eyeY(f) + 0.12 + (f.jy > 0 ? f.jy : 0) + Math.sin(C.fp) * 0.9 - 0.12, f.z + cy * cp * 0.9 + sy * k);
  }
  return out.set(f.x + s * 0.95 * S_SOLD + c * 0.12, f.y + 1.3 * S_SOLD, f.z + c * 0.95 * S_SOLD - s * 0.12);
}

// ── інтро: десант на арену → відлік ──
function intro(dt) {
  // бійці вже стоять на острові; камера з'їжджає з плану лобі до поля бою
  if (G.t > 2.6) { G.phase = 'count'; G.countT = 0; G.countN = 4; }
}
function countdown(dt) {
  G.countT -= dt;
  for (const f of G.fighters) { f.aim = Math.min(1, f.aim + dt * 2); f.mode = 'stand'; }
  if (G.countT <= 0) {
    G.countN--; G.countT = 0.85;
    const el = $('so-countdown');
    if (G.countN > 0) { el.textContent = G.countN; BR3.snd('br-beep', 0.7); }
    else { el.textContent = 'БОЙ!'; BR3.snd('br-go', 0.8); G.phase = 'fight'; G.fightT = 0; G.zoneNext = 14; setTimeout(() => { if ($('so-countdown').textContent === 'БОЙ!') $('so-countdown').textContent = ''; }, 900); }
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
}

// ── бій ──
function fight(dt) {
  G.fightT += dt;
  zoneTick(dt);
  const al = alive();
  for (const f of al) {
    if (!f.human) { brain(f, dt, al); continue; }
    f.fireCd -= dt; f.nadeCd -= dt; f.heat = Math.max(0, f.heat - dt * 0.6); f.path = null;
    const inp = mpInput(f); f.crouch = !!(inp && inp.cr);
    f.ads = !!(inp && inp.ads) && !(f.reload > 0); f.sprint = !!(inp && inp.sp) && !f.crouch && !f.ads;
    // стрибок: гравець шле лічильник стрибків — новий номер = новий стрибок (пакети input можуть дублюватись)
    if (inp && inp.jn != null) { if (f.jn == null) f.jn = inp.jn; else if (inp.jn !== f.jn) { f.jn = inp.jn; if (!(f.jy > 0)) f.jvy = 5.6; } }
    if (f.jvy || f.jy > 0) { f.jy = (f.jy || 0) + f.jvy * dt; f.jvy -= 16 * dt; if (f.jy <= 0) { f.jy = 0; f.jvy = 0; W.fx.dust(new THREE.Vector3(f.x, f.y, f.z), 0.3); } }
    if (f.reload > 0) { f.reload -= dt; if (f.reload <= 0) { f.reload = 0; f.ammo = MAG; } }
    else if (inp && inp.rl && f.ammo < MAG) f.reload = RELOAD_T;
  }
  for (const f of al) move(f, dt, al);
  for (const f of al) { if (f.human) humanShoot(f, al); else shoot(f, dt); }
  // зона шкодить
  if (G.zone) for (const f of alive()) {
    if (alive().length <= 1) break;
    if (Math.hypot(f.x - G.zone.x, f.z - G.zone.z) > G.zone.r) {
      f.zoneAcc = (f.zoneAcc || 0) + dt;
      if (f.zoneAcc > 0.5) { damage(f, (4 + G.zoneStage * 1.5) * f.zoneAcc, null, 'zone', null); f.zoneAcc = 0; }
    }
  }
  if (G.sandbox) sbxTick(dt);
  else if (alive().length <= 1 && G.phase === 'fight') finishFight();
}
function zoneTick(dt) {
  if (G.fightT < G.zoneNext) return;
  const stage = G.zoneStage++;
  if (!G.zone) {
    G.zone = { x: CX + (rnd() - 0.5) * 5, z: CZ + (rnd() - 0.5) * 5, r: AR + 5 };
  }
  if (stage === 0) { const c = nearFree(G.zone.x, G.zone.z); G.zone.x = c.x; G.zone.z = c.z; }
  // після 4-ї стадії зона стискається майже в точку — затяжний фінал не може тягнутись вічно
  const Z = G.zone, r1 = Math.max(stage >= 4 ? 1.2 : 3.5, Z.r * (stage === 0 ? 0.62 : 0.66));
  const shift = (Z.r - r1) * 0.35, a = rnd() * TAU;
  let x1 = clamp(Z.x + Math.cos(a) * shift, CX - 6, CX + 6), z1 = clamp(Z.z + Math.sin(a) * shift, CZ - 6, CZ + 6);
  { const c = nearFree(x1, z1); x1 = c.x; z1 = c.z; }   // центр зони — лише там, куди всі можуть дійти
  Z.anim = { t: 0, d: 6, r0: Z.r, r1, x0: Z.x, z0: Z.z, x1, z1 };
  G.zoneNext = G.fightT + 15;
  BR3.snd('br-zone', 0.55);
}
function brain(f, dt, al) {
  f.think -= dt; f.fireCd -= dt; f.nadeCd -= dt; f.heat = Math.max(0, f.heat - dt * 0.6);
  if (f.think > 0) return;
  f.think = 0.28 + rnd() * 0.25;
  // ціль: видимий ворог; поточну тримаємо, поки її видно (без перескоків між двома щокроку), слабших — у пріоритеті
  let best = null, bd = 1e9, vis = null, vs = 1e9;
  const prevT = f.target;
  const keep = prevT && prevT.alive && Math.hypot(prevT.x - f.x, prevT.z - f.z) < 40 && losTo(f, prevT);
  for (const e of al) {
    if (e === f) continue;
    const d = Math.hypot(e.x - f.x, e.z - f.z);
    if (d < bd) { bd = d; best = e; }
    if (keep) continue;
    const sc = d * (0.6 + 0.4 * e.hp / 100);
    if (d < 38 && sc < vs && losTo(f, e)) { vs = sc; vis = e; }
  }
  if (keep) {
    vis = prevT;
    // хтось інший вискочив зовсім поруч — перемикаємось
    const dp = Math.hypot(prevT.x - f.x, prevT.z - f.z);
    for (const e of al) { if (e === f || e === prevT) continue; const d = Math.hypot(e.x - f.x, e.z - f.z); if (d < dp * 0.45 && d < 10 && losTo(f, e)) { vis = e; break; } }
  }
  f.target = vis || null; f.visible = !!vis;
  if (vis && vis !== prevT) {
    // помітив нового ворога: спершу час реакції (довший, якщо той збоку чи за спиною; коротший, якщо саме він щойно влучив),
    // потім «кидок» прицілу з похибкою — без цього боти наводились миттєво й виглядали як чітери
    const off = Math.abs(angD(Math.atan2(vis.x - f.x, vis.z - f.z), f.yaw));
    f.reactT = 0.2 + rnd() * 0.25 + Math.min(0.45, off / Math.PI * 0.55);
    if (f.hurtBy === vis && G.t - (f.hitT || -9) < 1.5) f.reactT *= 0.5;
    const again = f.lastSeen && f.lastSeen.who === vis && G.t - f.lastSeen.t < 1.6;   // той самий ворог на мить сховався за деревом — «впізнаємо» швидко
    if (again) f.reactT = 0.06 + rnd() * 0.1;
    f.aimOff = (rnd() - 0.5) * (again ? 0.1 : 0.26); f.aimOffP = (rnd() - 0.5) * 0.1; f.errT = 0.2 + rnd() * 0.2; f.errGoal = 0; f.errGoalP = 0;
    f.onAim = 0; f.holdT = 0.07 + rnd() * 0.13; f.engaged = false; f.tgx = vis.x; f.tgz = vis.z;
  }
  if (vis) { f.lastSeen = { x: vis.x, z: vis.z, t: G.t, who: vis }; f.aimHoldT = G.t + 1.4; }
  // «чує» стрільця: влучили, а його не видно — знає приблизно, звідки
  const hurt = !vis && f.hurtBy && f.hurtBy.alive && G.t - (f.hitT || -9) < 0.8 ? f.hurtBy : null;
  if (hurt) f.lastSeen = { x: hurt.x + (rnd() - 0.5) * 4, z: hurt.z + (rnd() - 0.5) * 4, t: G.t, who: hurt };
  const threat = vis || hurt;
  const zoneOut = G.zone && Math.hypot(f.x - G.zone.x, f.z - G.zone.z) > G.zone.r - 2.5;
  let goal = null;
  // граната поруч — тікаємо від місця падіння (одразу, поки не рвонула)
  if (f.dodgeT > G.t) goal = f.dodgeG;
  else for (const n of G.nades) {
    if (n.by === f && G.t - (f.nadeAt || -9) > 2) continue;
    const nx = n.tx == null ? n.p.x : n.tx, nz = n.tz == null ? n.p.z : n.tz, d = Math.hypot(nx - f.x, nz - f.z);
    if (d > 6.5 || (n.seen && n.seen.has(f))) continue;
    (n.seen || (n.seen = new Set())).add(f);
    if (rnd() < 0.15) continue;   // не помітив
    const L = d || 1, ax = d > 0.2 ? (f.x - nx) / L : Math.sin(f.yaw + Math.PI), az = d > 0.2 ? (f.z - nz) / L : Math.cos(f.yaw + Math.PI);
    f.dodgeG = nearFree(f.x + ax * (8 - d), f.z + az * (8 - d)); f.dodgeT = G.t + n.fuse + 0.3; goal = f.dodgeG; f.crouch = false; f.cover = null;
    f.goal = null; f.path = null;
    break;
  }
  // граната — одна на весь фінал, тож лише коли варто: ворог щойно сховався, або купка ворогів
  if (!goal && f.nades > 0 && f.nadeCd <= 0 && best) {
    let tgt = null;
    if (!vis && f.lastSeen && f.lastSeen.who && f.lastSeen.who.alive && G.t - f.lastSeen.t < 3.5 && G.t - f.lastSeen.t > 0.6) tgt = f.lastSeen;
    else if (vis) { let n = 0; for (const e of al) if (e !== f && Math.hypot(e.x - vis.x, e.z - vis.z) < 4.5) n++; if (n >= 2) tgt = vis; }
    if (tgt) {
      const d = Math.hypot(tgt.x - f.x, tgt.z - f.z);
      if (d > 7 && d < 20) { throwNade(f, tgt.x + (rnd() - 0.5) * 2, tgt.z + (rnd() - 0.5) * 2); f.nades--; f.nadeCd = 3; }
    }
  }
  // куди йти
  if (goal) { /* ухиляємося від гранати */ }
  else if (zoneOut) goal = towardZone(f);
  else if (threat) {
    const dT = Math.hypot(threat.x - f.x, threat.z - f.z);
    const weak = f.hp < 40 && threat.hp > f.hp + 10;               // програє дуель — відходить у глибоке укриття
    const push = vis && vis.hp < 35 && f.hp > 55 && dT > 9 && dT < 24;   // ворог майже добитий — тиснемо
    if (push) {
      f.cover = null; f.crouch = false;
      const L = dT || 1; goal = { x: vis.x - (vis.x - f.x) / L * 7, z: vis.z - (vis.z - f.z) / L * 7 };
    } else {
      // укриття тримаємо кілька секунд; міняємо, лише коли воно перестало прикривати від цього ворога
      const stale = !f.cover || G.t > f.coverT || f.coverFor !== threat || f.coverWeak !== weak ||
        (Math.hypot(f.cover.x - f.x, f.cover.z - f.z) < 1.2 && !rayHit(threat.x, 1.5, threat.z, f.cover.x, 0.75, f.cover.z));
      if (stale) { f.cover = findCover(f, threat, weak); f.coverT = G.t + 4 + rnd() * 3; f.coverFor = threat; f.coverWeak = weak; f.strafeT = 0; }
      const C = f.cover, dC = C ? Math.hypot(C.x - f.x, C.z - f.z) : 0;
      if (C && dC > 2.6) { goal = C; f.crouch = false; }
      else {
        // на позиції: за низьким укриттям — присідаємо між чергами; за високим — виглядаємо вбік відрізками (0.7–1.6 с), а не смикаємось щокроку
        f.crouch = !!(vis && f.lowCover && f.fireCd > 0.25);
        if (vis && !f.lowCover) {
          if (G.t > f.strafeT) {
            f.strafeT = G.t + 0.7 + rnd() * 0.9; f.strafe *= -1; f.strafeOn = rnd() < 0.65;
            const bx = C ? C.x : f.x, bz = C ? C.z : f.z, ang = Math.atan2(vis.x - bx, vis.z - bz) + Math.PI / 2 * f.strafe;
            f.strafeG = { x: bx + Math.sin(ang) * 1.7, z: bz + Math.cos(ang) * 1.7 };
            if (!cellFree(f.strafeG.x, f.strafeG.z)) f.strafeOn = false;
          }
          goal = f.strafeOn ? f.strafeG : null;
        } else goal = C && dC > 0.7 ? C : null;
      }
    }
  } else {
    f.crouch = false;
    const ls = f.lastSeen && G.t - f.lastSeen.t < 6 ? f.lastSeen : best;
    if (ls) goal = { x: ls.x, z: ls.z };
  }
  const moveTol = threat ? 1.2 : 2.5;   // за ворогом, що біжить, — шлях не перераховуємо щокроку
  if (goal && (!f.goal || Math.hypot(goal.x - f.goal.x, goal.z - f.goal.z) > moveTol || !f.path)) {
    f.goal = goal; f.path = findPath(f.x, f.z, goal.x, goal.z); f.pi = 0;
    // до цілі не дійти — йдемо до центру зони (там рано чи пізно зустрінуться всі)
    if (!f.path) { const c = G.zone ? nearFree(G.zone.x, G.zone.z) : nearFree(CX, CZ); f.path = findPath(f.x, f.z, c.x, c.z); }
  }
  if (!goal) { f.path = null; f.goal = null; }
}
function towardZone(f) {
  const Z = G.zone, dx = Z.x - f.x, dz = Z.z - f.z, d = Math.hypot(dx, dz) || 1, k = Math.max(0, d - Z.r * 0.55);
  return { x: f.x + dx / d * k, z: f.z + dz / d * k };
}
function findCover(f, e, deep) {
  let best = null, bs = -1e9;
  for (let k = 0; k < 16; k++) {
    const a = rnd() * TAU, r = 1.5 + rnd() * (deep ? 9 : 7), x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
    if (!cellFree(x, z)) continue;
    if (G.zone && Math.hypot(x - G.zone.x, z - G.zone.z) > G.zone.r - 2) continue;
    const de = Math.hypot(e.x - x, e.z - z); if (de < 5) continue;
    const hidLow = !!rayHit(e.x, 1.5, e.z, x, 0.75, z);
    const hidHigh = !!rayHit(e.x, 1.5, e.z, x, 1.3, z);
    const peek = !rayHit(x, 1.5, z, e.x, 1.25, e.z);
    let s = deep ? (hidLow ? 2 : 0) + (hidHigh ? 5 : 0) - r * 0.15 + Math.min(de, 26) * 0.12
      : (hidLow ? 3 : 0) + (peek && hidLow && !hidHigh ? 4 : 0) + (hidHigh ? 1.5 : 0) - r * 0.25 - Math.abs(de - 14) * 0.12;
    if (s > bs) { bs = s; best = { x, z, low: hidLow && !hidHigh }; }
  }
  f.lowCover = best ? best.low : false;
  return best;
}
const _sep = { x: 0, z: 0 };
function move(f, dt, al) {
  let mvx = 0, mvz = 0;
  const inp = f.human ? mpInput(f) : null;
  if (inp) { mvx = inp.mx; mvz = inp.mz; }
  else if (f.path && f.pi < f.path.length) {
    const p = f.path[f.pi], dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
    if (d < 0.35) f.pi++;
    else { mvx = dx / d; mvz = dz / d; }
  }
  // розштовхування
  for (const o of al) { if (o === f) continue; const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz); if (d < 0.9 && d > 1e-4) { const k = (0.9 - d) / 0.9 * 1.4; mvx += dx / d * k; mvz += dz / d * k; } }
  const moving = Math.hypot(mvx, mvz) > 0.25;
  let sp = f.human ? (f.crouch ? 2.4 : f.sprint ? 7.4 : f.ads ? 3.4 : 5.2) : f.crouch ? 1.6 : (f.visible ? 3.6 : 5.8);
  const wk = WK();
  if (f.human) { if (f.gy == null) f.gy = f.y; const dp = wk.depth(f.x, f.z, f.gy); if (dp > 0.3) sp = Math.min(sp, dp > 0.75 ? 2.6 : 3.8); }   // вбрід повільніше
  if (moving) { const L = Math.hypot(mvx, mvz); mvx /= L; mvz /= L; if (f.crouch && f.path) f.crouch = false; }
  const acc = Math.min(1, dt * (f.human ? 10 : 6));   // боти розганяються й гальмують плавніше — без ривків
  f.vx += ((moving ? mvx * sp : 0) - f.vx) * acc; f.vz += ((moving ? mvz * sp : 0) - f.vz) * acc;
  const px = f.x, pz = f.z;
  if (f.human) {
    // гравець: уступи, мости, каміння, вода вбрід — BR3.Walk (те саме рахує сторінка гравця в себе)
    wk.move(f, px + f.vx * dt, pz + f.vz * dt, G.boxes);
    f.y += f.shift;
    if (f.landed) W.fx.dust(new THREE.Vector3(f.x, f.gy, f.z), 0.3);
  } else {
    f.x += f.vx * dt; f.z += f.vz * dt;
    if (navH(f.x, f.z) < 0.3 && navH(px, pz) >= 0.3) { f.x = px; f.z = pz; f.vx *= -0.3; f.vz *= -0.3; }   // боти у воду не заходять
    for (const b of G.boxes) if (!b.dead) pushOut(f, b, 0.35);
    f.gy = Math.max(wk.probe(f.x, f.z, f.gy == null ? f.y : f.gy, wk.P).y, -0.3);
  }
  // межа: ботів тримає поле бою (їхня сітка шляхів), живого гравця — ні: «невидимої стіни» немає, назад у круг жене зона
  const lim = f.human && !G.sandbox ? AR + HUMAN_OUT : AR - 0.3, ad = areaD(f.x, f.z); if (ad > lim) { f.x = CX + (f.x - CX) / ad * lim; f.z = CZ + (f.z - CZ) / ad * lim; }
  // висота — плавно за опорою: злами рельєфу й сходинки не «трусять» модель і камеру
  f.y += (f.gy - f.y) * Math.min(1, dt * 16);
  const spd = Math.hypot(f.vx, f.vz);
  f.moving = f.moving ? spd > 0.45 : spd > 1.0;   // гістерезис: анімація не перемикається туди-сюди на межі
  f.ph += dt * spd * 2.4;
  // куди дивимось
  const T = f.target;
  const runDir = Math.atan2(f.vx, f.vz), toT = T && T.alive ? Math.atan2(T.x - f.x, T.z - f.z) : 0;
  const wantTR = !!(T && T.alive && spd > 2.6 && Math.abs(angD(runDir, toT)) > (f.turnRun ? 1.6 : 2.0));
  if (wantTR !== !!f.turnRun && G.t > (f.turnRunT || 0)) { f.turnRun = wantTR; f.turnRunT = G.t + 0.9; }   // розвернувся — тримає це щонайменше ~1 с (без «туди-сюди» корпусом)   // убік (стрейф) — стріляє на ходу; спиною до ворога — лише коли справді тікає
  if (inp) {   // живий гравець: корпус — туди, куди цілиться мишкою/стіком
    f.turnRun = false; if (f.local) f.yaw = inp.aim; else f.yaw += angD(inp.aim, f.yaw) * Math.min(1, dt * 18);
    f.aim = 1; f.pitch = 0; f.vpitch = +inp.pitch || 0;
  } else if (T && T.alive && !f.turnRun && f.reactT > 0) {
    // ворога вже видно, але боєць ще «не зреагував»: дивиться, куди й дивився
    f.reactT -= dt; f.yawV *= Math.max(0, 1 - dt * 10); f.onAim = 0;
    if (spd > 0.5) f.yaw += angD(runDir, f.yaw) * Math.min(1, dt * 5);
    f.pitch *= Math.max(0, 1 - dt * 6);
  } else if (T && T.alive && !f.turnRun) {
    // ціль ведемо із запізненням (рухому — трохи «наздоганяємо»), похибка прицілу після кидка тане й далі повільно плаває
    f.tgx += (T.x - f.tgx) * Math.min(1, dt * 7); f.tgz += (T.z - f.tgz) * Math.min(1, dt * 7);
    f.errT -= dt;
    if (f.errT <= 0) { f.errT = 0.25 + rnd() * 0.4; const a = f.moving ? 0.11 : 0.06; f.errGoal = (rnd() - 0.5) * a; f.errGoalP = (rnd() - 0.5) * 0.05; }
    f.aimOff += (f.errGoal - f.aimOff) * Math.min(1, dt * 3.5); f.aimOffP += (f.errGoalP - f.aimOffP) * Math.min(1, dt * 3.5);
    // поворот — пружина з межею швидкості: розгін, легкий проліт за ціль і доведення (як рука з мишкою), а не миттєвий «прилип»
    const e = angD(Math.atan2(f.tgx - f.x, f.tgz - f.z) + f.aimOff, f.yaw);
    f.yawV = clamp(f.yawV + (e * 70 - f.yawV * 13) * dt, -6.5, 6.5); f.yaw += f.yawV * dt;
    f.onAim = Math.abs(e) < 0.1 && Math.abs(f.yawV) < 1.6 ? f.onAim + dt : 0;
    f.aim = Math.min(1, f.aim + dt * 4);
    const wp = Math.atan2(chestY(T) - eyeY(f), Math.hypot(T.x - f.x, T.z - f.z)) * 0.8 + f.aimOffP;
    f.pitch += (wp - f.pitch) * Math.min(1, dt * 8);
  } else {
    // ворог щойно зник з очей — ще мить дивимось туди, де він був (а не різко крутимо головою за бігом)
    const ls = f.lastSeen && G.t - f.lastSeen.t < 1.4 && spd < 3 ? f.lastSeen : null;
    if (ls) f.yaw += angD(Math.atan2(ls.x - f.x, ls.z - f.z), f.yaw) * Math.min(1, dt * 6);
    else if (spd > 0.5) f.yaw += angD(Math.atan2(f.vx, f.vz), f.yaw) * Math.min(1, dt * 6);
    f.aim = Math.max(0.55, f.aim - dt * 2); f.pitch *= 0.9; f.yawV = 0; f.onAim = 0;
  }
  f.mode = f.crouch ? 'crouch' : (spd > 4.2 ? 'run' : (spd > 0.6 ? 'walk' : 'stand'));
}
// виштовхнути бійця з коробки (повернуту — у її власних осях)
function pushOut(f, b, r) {
  const ex = f.x - b.x, ez = f.z - b.z; let lx = ex, lz = ez;
  if (b.c !== undefined) { lx = ex * b.c - ez * b.sn; lz = ex * b.sn + ez * b.c; }
  const hx = b.w / 2 + r, hz = b.d / 2 + r;
  if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) return false;
  if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = Math.sign(lx || 1) * hx; else lz = Math.sign(lz || 1) * hz;
  if (b.c !== undefined) { f.x = b.x + lx * b.c + lz * b.sn; f.z = b.z - lx * b.sn + lz * b.c; } else { f.x = b.x + lx; f.z = b.z + lz; }
  return true;
}
function angD(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }

// ── стрільба ──
const _mz = new THREE.Vector3(), _to = new THREE.Vector3(), _dir = new THREE.Vector3();
function shoot(f, dt) {
  const T = f.target;
  if (!T || !T.alive || f.fireCd > 0 || f.aim < 0.8 || f.reactT > 0) return;
  if (!f.engaged) { if (f.onAim < f.holdT) return; f.engaged = true; }   // перший постріл по новій цілі — коли приціл «сів» на неї й мить потримався
  if (Math.abs(angD(Math.atan2(T.x - f.x, T.z - f.z), f.yaw)) > 0.2) return;
  f.crouch = false;
  f.burst--; f.fireCd = f.burst > 0 ? 0.11 + rnd() * 0.04 : 0.55 + rnd() * 0.8;
  if (f.burst <= 0) f.burst = 3 + Math.floor(rnd() * 4);
  muzzle(f, _mz);
  // часом — у бочку поруч із ціллю
  let aimAt = T, barrel = null;
  for (const id in G.barrelBox) { const b = G.barrelBox[id]; if (b.dead) continue; if (Math.hypot(b.x - T.x, b.z - T.z) < 3 && rnd() < 0.35 && !rayHit(f.x, eyeY(f), f.z, b.x, ground(b.x, b.z) + 0.6, b.z) ) { barrel = b; break; } }
  const d = Math.hypot(T.x - f.x, T.z - f.z);
  let tx, ty, tz;
  if (barrel) { tx = barrel.x; ty = ground(barrel.x, barrel.z) + 0.6; tz = barrel.z; }
  else { tx = T.x; ty = chestY(T); tz = T.z; }
  _dir.set(tx - _mz.x, ty - _mz.y, tz - _mz.z).normalize();
  // перешкода на лінії вогню? Своя ж стінка/камінь під самим дулом (ближче 3 м) — не стріляємо в неї
  // (кулі «не долітали»: боєць садив чергу у власне укриття), а виходимо з-за нього
  const blk = rayHit(_mz.x, _mz.y, _mz.z, tx, ty, tz);
  if (blk && blk.b !== T && blk.b !== barrel && blk.t * d < 3 && blk.b.t !== 'crate' && blk.b.t !== 'barrel') {
    f.fireCd = 0.3; f.crouch = false; f.cover = null; f.coverT = 0; f.think = 0; f.path = null;
    if (G.stats) G.stats.held = (G.stats.held || 0) + 1;
    return;
  }
  f.shotAt = G.t; muzzleFx(f, _mz, _dir);
  f.yawV += (rnd() - 0.5) * 1.1; f.pitch += 0.012 + rnd() * 0.012;   // віддача: приціл трохи смикає
  BR3.snd(d < 14 || f === G.cam.focus ? 'br-shot' : 'br-shot2', f === G.cam.focus ? 0.5 : 0.28, 0.92 + rnd() * 0.16, 35);
  // діагностика (RSO.stats()): куди йдуть кулі
  const SX = G.stats || (G.stats = { shots: 0, hit: 0, miss: 0, blocked: {}, blockedNear: 0, thruGround: 0, dmg: 0 }); SX.shots++;
  { let under = 0; for (let k = 1; k < 10; k++) { const u = k / 10, px = _mz.x + (tx - _mz.x) * u, py = _mz.y + (ty - _mz.y) * u, pz = _mz.z + (tz - _mz.z) * u; if (py < ground(px, pz) - 0.05) { under = 1; break; } } SX.thruGround += under; }
  if (blk && blk.b !== T && !(barrel && blk.b === barrel)) { SX.blocked[blk.b.t] = (SX.blocked[blk.b.t] || 0) + 1; if (blk.t * d < 2.5) SX.blockedNear++; }
  if (barrel && (!blk || blk.b === barrel)) {
    _to.set(barrel.x, ty, barrel.z); W.fx.tracer(_mz, _to); W.fx.hit(_to, null); mpShot(f, _to, 0);
    barrel.hp -= 9; if (barrel.hp <= 0) explodeBarrel(barrel, f);
    return;
  }
  if (blk && blk.b !== T) {
    _to.set(_mz.x + (tx - _mz.x) * blk.t, _mz.y + (ty - _mz.y) * blk.t, _mz.z + (tz - _mz.z) * blk.t);
    W.fx.tracer(_mz, _to); W.fx.hit(_to, null); mpShot(f, _to, 0);
    if (rnd() < 0.15) BR3.snd('br-hit', 0.2, 0.9 + rnd() * 0.4, 120);
    if (blk.b.t === 'crate') { blk.b.hp -= 10; if (blk.b.hp <= 0) breakCrate(blk.b, _dir); }
    else if (blk.b.t === 'barrel') { blk.b.hp -= 9; if (blk.b.hp <= 0) explodeBarrel(blk.b, f); }
    return;
  }
  // влучання?
  let p = 0.48 * Math.max(0.18, 1 - d / 44);   // трохи влучніше: при 0.4 три чверті куль летіли повз, і здавалось, що урону нема
  if (T.moving) p *= 0.78; if (f.moving) p *= 0.75; if (T.crouch) p *= 0.6;
  p *= 1 + Math.min(0.4, f.heat * 0.08);
  if (rnd() < p) {
    const head = rnd() < 0.1;
    _to.set(T.x + (rnd() - 0.5) * 0.3, head ? T.y + 1.8 : chestY(T) + (rnd() - 0.5) * 0.3, T.z + (rnd() - 0.5) * 0.3);
    W.fx.tracer(_mz, _to); W.fx.star(_to); mpShot(f, _to, 1);
    damage(T, (7 + rnd() * 6) * (head ? 2 : 1), f, head ? 'head' : 'rifle', _dir.clone());
    f.heat += 1; G.stats.hit++;
  } else {
    G.stats.miss++;
    const miss = new THREE.Vector3((rnd() - 0.5) * 2.6, (rnd() - 0.5) * 1.4, (rnd() - 0.5) * 2.6);
    _to.set(tx, ty, tz).add(miss); const ext = _to.clone().sub(_mz).normalize().multiplyScalar(6); _to.add(ext); const gy = ground(_to.x, _to.z); _to.y = Math.max(gy + 0.02, _to.y);
    W.fx.tracer(_mz, _to); mpShot(f, _to, 0); if (_to.y < gy + 0.1) W.fx.hit(_to, new THREE.Vector3(0, 1, 0));
  }
}
// влучання видно: над ціллю спливає червоне число урону, сама ціль смикається й на мить червоніє
function hitFx(T, dmg, kind, dir) {
  (G.pops || (G.pops = [])).push({ x: T.x, y: T.y, z: T.z, t: G.t, v: Math.max(1, Math.round(dmg)), head: kind === 'head', zone: kind === 'zone' });
  if (G.pops.length > 80) G.pops.splice(0, G.pops.length - 80);
  if (kind !== 'zone') { T.jolt = 0.22; T.joltX = dir ? dir.x : 0; T.joltZ = dir ? dir.z : 0; }
}
function damage(T, dmg, by, kind, dir) {
  if (!T.alive) return;
  // не допускаємо нічиєї: останній живий не гине, якщо гинуть усі
  const rest = alive().filter(f => f !== T);
  if (!rest.length) return;
  T.hp -= dmg; T.heat += 0.5; if (by) by.dmg += dmg;
  T.hitT = G.t; T.hurtBy = by || null; hitFx(T, dmg, kind, dir);
  if (T.hp <= 0 && T.local) sbxRespawn(T, by, kind);
  else if (T.hp <= 0) kill(T, by, kind, dir);
  else if (G.t - (T.hitReactAt || -9) > 0.9) { T.hitReactAt = G.t; T.hitReactT = 0.3; }   // смикнувся від кулі (анімація HitReact)
}
function kill(T, by, kind, dir, blast) {
  T.alive = false; T.hp = 0; T.diedT = G.t; G.lastDead = T;
  if (by && by !== T) by.kills++;
  const imp = blast ? blast : (dir ? dir.clone().setY(0).normalize().multiplyScalar(kind === 'head' ? 7 : 5).setY(3) : new THREE.Vector3(0, 2, 0));
  // падіння навзнак від удару + фізичний відкид (від вибуху — політ)
  T.vx = imp.x * (blast ? 0.9 : 0.6); T.vz = imp.z * (blast ? 0.9 : 0.6); T.vy = blast ? imp.y : 3.5; T.air = true;
  T.yaw = Math.atan2(-imp.x, -imp.z); T.moving = false; T.target = null;
  if (T.chuteMesh) T.chuteMesh.visible = false;
  BR3.snd('br-death', 0.45, 0.9 + rnd() * 0.25, 150);
  addFeed(by, T, kind);
  const left = alive().length;
  // останній кіл — уповільнення без руху камери: загальний план лишається, переможений плавно падає
  if (left === 1 && !G.sandbox) { G.slow = 0.25; G.slowT = 1.8; G.freezeCam = true; }
  if (T === G.cam.focus && !G.cam.manual) G.cam.sw = 0;
}

// ── гранати, бочки, ящики ──
function throwNade(f, tx, tz) {
  const T = clamp(Math.hypot(tx - f.x, tz - f.z) / 13, 0.7, 1.4), g = 22;
  const p = new THREE.Vector3(f.x, f.y + 1.7, f.z), gy = ground(tx, tz), v = new THREE.Vector3((tx - f.x) / T, (gy - p.y + 0.5 * g * T * T) / T, (tz - f.z) / T);
  const mesh = new THREE.Mesh(W.nadeGeo, W.nadeMat); mesh.scale.setScalar(W.nadeS || 1.4); mesh.castShadow = true; W.scene.add(mesh);
  G.nades.push({ p, v, fuse: T + 0.9, mesh, by: f, tx, tz, spin: V3().set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), g });
  f.aim = 0.3; f.nadeAt = G.t;
}
function stepNades(dt) {
  for (let i = G.nades.length - 1; i >= 0; i--) {
    const n = G.nades[i]; n.fuse -= dt;
    n.v.y -= n.g * dt; n.p.addScaledVector(n.v, dt);
    // земля, каміння й настили — по карті висот: уступ вище ~0.7 м для гранати стіна (відскок назад)
    const pr = WK().probe(n.p.x, n.p.z, n.p.y + 0.15, WK().P), ngy = Math.max(pr.y, ground(n.p.x, n.p.z)) + 0.12;
    if (pr.block) { n.p.x -= n.v.x * dt; n.p.z -= n.v.z * dt; n.v.x *= -0.45; n.v.z *= -0.45; }
    if (n.p.y < ngy) { n.p.y = ngy; if (Math.abs(n.v.y) > 2) BR3.snd('br-clink', 0.35, 1, 120); n.v.y = Math.abs(n.v.y) * 0.35; n.v.x *= 0.55; n.v.z *= 0.55; }
    for (const b of G.boxes) {
      if (b.dead || b.soft || n.p.y >= b.h + 0.12) continue;
      const ex = n.p.x - b.x, ez = n.p.z - b.z; let lx = ex, lz = ez;
      if (b.c !== undefined) { lx = ex * b.c - ez * b.sn; lz = ex * b.sn + ez * b.c; }
      const hx = b.w / 2 + 0.12, hz = b.d / 2 + 0.12;
      if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
      const ox = hx - Math.abs(lx), oz = hz - Math.abs(lz), oy = b.h + 0.12 - n.p.y;
      if (oy < ox && oy < oz) { n.p.y = b.h + 0.12; n.v.y = Math.abs(n.v.y) * 0.35; continue; }
      if (ox < oz) lx = Math.sign(lx || 1) * hx; else lz = Math.sign(lz || 1) * hz;
      if (b.c !== undefined) { n.p.x = b.x + lx * b.c + lz * b.sn; n.p.z = b.z - lx * b.sn + lz * b.c; n.v.x *= -0.5; n.v.z *= -0.5; }
      else if (ox < oz) { n.p.x = b.x + lx; n.v.x *= -0.5; } else { n.p.z = b.z + lz; n.v.z *= -0.5; }
    }
    n.mesh.position.copy(n.p); n.mesh.rotateOnAxis(n.spin, dt * 12 * Math.min(1, n.v.length() / 4));
    if (n.fuse <= 0) { W.scene.remove(n.mesh); G.nades.splice(i, 1); explode(n.p.clone(), 1.1, n.by); }
  }
}
function explode(at, power, by) {
  mpEvent(['x', +at.x.toFixed(2), +at.y.toFixed(2), +at.z.toFixed(2), power]);
  W.fx.boom(at, power); BR3.snd('br-boom', 0.8, 0.9 + rnd() * 0.2, 50);
  const R = 5.4 * power;
  // хто в радіусі — шкода (стіни глушать)
  const al = alive();
  const victims = [];
  for (const f of al) {
    const d = Math.hypot(f.x - at.x, f.z - at.z); if (d > R) continue;
    const shield = rayHit(at.x, at.y + 0.4, at.z, f.x, f.y + 1.0, f.z, true) ? 0.3 : 1;
    victims.push({ f, dmg: 72 * Math.pow(1 - d / R, 0.8) * shield, d });
  }
  victims.sort((a, b) => a.dmg - b.dmg);
  for (const v of victims) {
    const f = v.f; if (!f.alive) continue;
    const rest = alive().filter(o => o !== f); if (!rest.length) break;
    f.hp -= v.dmg; if (by && by !== f) by.dmg += v.dmg; hitFx(f, v.dmg, 'boom', null);
    if (f.hp <= 0) {
      const dir = new THREE.Vector3(f.x - at.x, 0, f.z - at.z); const L = dir.length() || 1; dir.multiplyScalar(1 / L);
      kill(f, by, 'boom', null, dir.multiplyScalar(Math.max(8, 26 - L * 3)).setY(12 + rnd() * 6));
    }
  }
  // ragdoll'и й уламки відкидає
  for (const f of G.fighters) if (!f.alive && f.diedT < G.t) {
    const d = Math.hypot(f.x - at.x, f.z - at.z);
    if (d < R * 1.4) { const k = 1 - d / (R * 1.4), L = d || 1; f.vx += (f.x - at.x) / L * 16 * k; f.vz += (f.z - at.z) / L * 16 * k; f.vy = Math.max(f.vy || 0, 10 * k); f.air = true; }
  }
  for (const d of W.planks.list) { const dd = d.p.distanceTo(at); if (dd < R * 1.3) { d.rest = 0; d.v.add(d.p.clone().sub(at).normalize().multiplyScalar(14 * (1 - dd / (R * 1.3)))).y += 6; } }
  // ящики й бочки поруч
  for (const b of G.boxes) {
    if (b.dead) continue;
    const d = Math.hypot(b.x - at.x, b.z - at.z);
    if (b.t === 'crate' && d < 3.4 * power) breakCrate(b, new THREE.Vector3(b.x - at.x, 0.5, b.z - at.z).normalize());
    if (b.t === 'barrel' && d < 3.2 * power) setTimeout(() => { if (G && !b.dead) explodeBarrel(b, by); }, 140 + rnd() * 120);
  }
}
function explodeBarrel(b, by) {
  if (b.dead) return;
  b.dead = true; setInstVisible(W.barrelInst, b.id, false);
  buildNav();
  explode(new THREE.Vector3(b.x, ground(b.x, b.z) + 0.6, b.z), 1.35, by);
}
function breakCrate(b, dir) {
  if (b.dead) return;
  b.dead = true; setInstVisible(W.crateInst, b.id, false);
  buildNav();
  BR3.snd('br-crate', 0.55, 0.9 + rnd() * 0.2, 80);
  const base = new THREE.Vector3(b.x, ground(b.x, b.z) + 0.65, b.z);
  for (let i = 0; i < 9; i++) {
    const p = base.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.1, (rnd() - 0.2) * 1.0, (rnd() - 0.5) * 1.1));
    const v = (dir ? dir.clone().multiplyScalar(4 + rnd() * 4) : V3()).add(new THREE.Vector3((rnd() - 0.5) * 6, 3 + rnd() * 5, (rnd() - 0.5) * 6));
    const lng = rnd() < 0.5;
    W.planks.spawn(p, v, new THREE.Vector3(lng ? 1.25 : 0.5, 0.1, lng ? 0.22 : 0.5), null);
  }
  W.fx.hit(base, new THREE.Vector3(0, 1, 0)); W.fx.dust(new THREE.Vector3(b.x, base.y - 0.6, b.z), 0.6);
}

// ── фінал бою ──
function finishFight() {
  const al = alive();
  const w = al[0] || G.lastDead || null;
  G.winner = w;
  G.phase = 'outro'; G.outroT = 0;
  mpSend({ t: 'end', w: w ? G.fighters.indexOf(w) : -1, nick: w ? w.nick : null }); mpRoster();
  if (!G.killcam && !G.freezeCam) { G.slow = 1; }   // уповільнення останнього кіла доживає своє (камера стоїть)
}
function outro(dt) {
  G.outroT += dt / Math.max(0.2, G.slow);
  const w = G.winner;
  if (!w) return;
  if (G.slowT <= 0 && !G.celebrated) {
    G.celebrated = true;
    w.mode = 'win'; w.aim = 0; w.crown = true; w.target = null;
    W.fx.confetti(new THREE.Vector3(w.x, w.y + 5, w.z), 160, 10);
    BR3.snd('br-win', 0.35, 1, 4000);   // тихіше (було 0.8) і не двічі: фінал і лобі грали його один за одним — звучало подвійно гучно
    $('so-winner-name').textContent = w.nick; $('sf-win-kills').textContent = w.kills || 0; $('sf-win-dmg').textContent = Math.round(w.dmg || 0);
    if (window.kpWinnerInfo) kpWinnerInfo($('sf-winfo'), w.nick);
    $('so-winner').style.setProperty('--pc', BR3.cssOf(w.nick)); $('sf-win-av').innerHTML = avatarHtml(w.nick);
    setTimeout(() => { if (G && G.winner === w) $('so-winner').classList.add('show'); }, 900);
    // переможця записуємо одразу (лобі оновить свій стан)
    const cb = G.onWinner; G.onWinner = null;
    if (cb) { try { cb({ nick: w.nick, col: w.src.col, row: w.src.row }); } catch (e) { console.warn(e); } }
  }
  if (G.celebrated) {
    w.mode = 'win';
    w.yaw += angD(Math.atan2(W.camera.position.x - w.x, W.camera.position.z - w.z), w.yaw) * Math.min(1, dt * 3);   // обличчям до камери
    if (G.outroT > 2 && Math.floor(G.outroT * 0.5) !== Math.floor((G.outroT - dt) * 0.5)) W.fx.confetti(new THREE.Vector3(w.x, w.y + 6, w.z), 60, 12);
    W.spot.intensity += (2.6 - W.spot.intensity) * Math.min(1, dt * 2);
    W.spot.position.set(w.x, w.y + 16, w.z + 3); W.spot.target.position.set(w.x, w.y, w.z);
  }
}

// ── камера-режисер: MOBA-кут зверху (як у лобі); кіно-ракурси — лише на останньому вбивстві й переможці ──
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3();
const PITCH = 0.98;
function mobaPose(x, z, D, pos, look) { look.set(x, ground(x, z) + 1, z); pos.set(x, look.y + Math.sin(PITCH) * D, z + Math.cos(PITCH) * D); }
function camera(rdt, dt) {
  const C = G.cam, cam = W.camera;
  const al = alive();
  let pos = _cp, look = _cl, low = false, fpsNow = false;
  if (G.freezeCam && G.slowT > 0) {
    pos.copy(C.pos); look.copy(C.look);   // камера стоїть, поки триває уповільнення
  } else if (G.phase === 'lobby' || G.phase === 'intro' || G.phase === 'count') {
    // охоплюємо всіх бійців (а не центр клітинки, де їх може й не бути)
    let sx = 0, sz = 0; for (const f of G.fighters) { sx += f.x; sz += f.z; }
    const n = G.fighters.length || 1, mx = sx / n, mz = sz / n;
    let sp = 0; for (const f of G.fighters) sp = Math.max(sp, Math.hypot(f.x - mx, f.z - mz));
    mobaPose(mx, mz + 1, clamp(sp * 1.6 + 18, 32, 72), pos, look);
  } else if (G.killcam && G.slowT > 0) {
    const K = G.killcam, c = V3().set(K.victim.x, K.victim.y + 0.8, K.victim.z);
    K.t += rdt; const a = K.t * 0.9 + 0.4;
    pos.set(c.x + Math.sin(a) * 6, c.y + 5, c.z + Math.cos(a) * 6); look.copy(c); low = true;
  } else if (G.phase === 'outro' && G.winner) {
    const w = G.winner, a = G.outroT * 0.3;
    pos.set(w.x + Math.sin(a) * 6.5, w.y + 11.5, w.z + Math.cos(a) * 6.5); look.set(w.x, w.y + 0.7, w.z); low = true;   // на острові навколо скелі й будинки — тримаємось вище
  } else if (C.mode === 'overview') {
    mobaPose(CX, CZ + 1, 52, pos, look);
  } else {
    // автовибір: де найгарячіше; камера — над бійцем, трохи на ціль
    C.sw -= rdt;
    if (!C.manual && (C.sw <= 0 || !C.focus || !C.focus.alive)) {
      let best = null, bs = -1;
      for (const f of al) { let s = f.heat * 2 + f.kills + (f.visible ? 2 : 0) + (G.t - (f.hitT || -9) < 2 ? 3 : 0); if (f === C.focus && f.alive) s *= 1.3; if (s > bs) { bs = s; best = f; } }
      C.sw = best !== C.focus ? 4.5 : 1.5;
      C.focus = best || al[0];
    }
    const f = C.focus && (C.focus.alive || C.manual) ? C.focus : al[0];
    if (C.fps && f && f.alive && G.phase === 'fight') {
      // очима бійця: камера на рівні очей, погляд — куди він цілиться (у живого гравця — кут з його екрана)
      const wp = f.human && f.vpitch != null ? f.vpitch : (f.pitch || 0);
      if (C.fpsOf !== f) { C.fpsOf = f; C.fy = f.yaw; C.fp = wp; }
      if (f.local) { C.fy = f.yaw; C.fp = wp; }   // сам керуєш — без згладжування, миша відгукується одразу
      else { C.fy += angD(f.yaw, C.fy) * Math.min(1, rdt * 16); C.fp += (clamp(wp, -1.3, 1.3) - C.fp) * Math.min(1, rdt * 12); }
      const spd = Math.hypot(f.vx || 0, f.vz || 0), bob = f.jy > 0 ? 0 : Math.abs(Math.sin((f.ph || 0) * 0.45)) * 0.035 * Math.min(1, spd / 5);   // фаза кроку — за пройденим шляхом (а не час × швидкість: то смикало камеру на розгоні)
      pos.set(f.x, eyeY(f) + 0.12 + (f.jy > 0 ? f.jy : 0) + bob, f.z);
      if (f.local && VM) { const fv = 72 - 24 * (VM.ads || 0); if (Math.abs(cam.fov - fv) > 0.1 && C.fpsNow) { cam.fov = fv; cam.updateProjectionMatrix(); } }   // «прогулянка»: через приціл (ПКМ) — наближення
      look.set(pos.x + Math.sin(C.fy) * Math.cos(C.fp), pos.y + Math.sin(C.fp), pos.z + Math.cos(C.fy) * Math.cos(C.fp));
      fpsNow = true;
    } else if (al.length === 2 && !C.manual) {
      const [a, b] = al, L = Math.hypot(b.x - a.x, b.z - a.z);
      mobaPose((a.x + b.x) / 2, (a.z + b.z) / 2, clamp(L * 1.1 + 14, 20, 46), pos, look);
    } else if (f) {
      let tx = f.x, tz = f.z, D = 24;
      if (f.target && f.target.alive) { tx = (f.x * 2 + f.target.x) / 3; tz = (f.z * 2 + f.target.z) / 3; D = clamp(Math.hypot(f.target.x - f.x, f.target.z - f.z) * 0.9 + 16, 22, 40); }
      mobaPose(tx, tz, D, pos, look);
    }
  }
  if (low) { camSafe(pos, look); propSafe(pos, look); }
  if (!fpsNow) C.fpsOf = null;
  if (C.fpsNow !== fpsNow) {   // перемикання виду: ширший кут і ближня площина для «очей», власну модель бійця ховаємо
    C.fpsNow = fpsNow; cam.fov = fpsNow ? 72 : 34; cam.near = fpsNow ? 0.12 : 0.5; cam.updateProjectionMatrix();
    if (fpsNow) { C.pos.copy(pos); C.look.copy(look); }
  }
  for (const q of G.fighters) if (q.obj) q.obj.visible = !(fpsNow && q === C.fpsOf);
  if (!C.ready) { C.pos.copy(pos); C.look.copy(look); C.ready = true; }
  const k = fpsNow ? 1 : Math.min(1, rdt * (G.killcam && G.slowT > 0 ? 6 : G.phase === 'intro' ? 1.8 : 2.4));
  C.pos.lerp(pos, k); C.look.lerp(look, k);
  cam.position.copy(C.pos);
  const sh = W.fx.shake; if (sh > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh).multiplyScalar(0.6));
  cam.lookAt(C.look);
}

// кіно-ракурси: якщо між камерою й ціллю модель острова (скеля, будинок, крона) — піднімаємо камеру, поки не стане видно
const _ray = new THREE.Raycaster(), _rd = new THREE.Vector3();
function propSafe(p, look) {
  if (!RV.props || !RV.props.length) return;
  for (let k = 0; k < 6; k++) {
    _rd.subVectors(p, look); const L = _rd.length(); _rd.multiplyScalar(1 / L);
    _ray.set(look, _rd); _ray.far = L; _ray.near = 0.6;
    const hit = _ray.intersectObjects(RV.props, false);
    if (!hit.length) return;
    // вище й ближче: кут стає крутішим, і перешкода лишається збоку
    const hx = p.x - look.x, hz = p.z - look.z;
    p.x = look.x + hx * 0.72; p.z = look.z + hz * 0.72; p.y += 3.2;
  }
}
function camSafe(p, look) {
  // між камерою й ціллю стіна/контейнер — піднімаємо камеру над нею
  for (let k = 0; k < 3; k++) {
    const blk = rayHit(p.x, p.y, p.z, look.x, look.y + 0.6, look.z);
    if (!blk || blk.b.t === 'low' || blk.b.t === 'barrel') break;
    p.y = Math.max(p.y + 0.5, blk.b.h + 2.6);
  }
  for (const b of G.boxes) {
    if (b.dead || b.deco) continue;
    if (Math.abs(p.x - b.x) < b.ax + 0.6 && Math.abs(p.z - b.z) < b.az + 0.6 && p.y < b.h + 0.8) p.y = b.h + 0.9;
  }
  p.x = clamp(p.x, CX - 45, CX + 45); p.z = clamp(p.z, CZ - 45, CZ + 45);
  p.y = Math.max(p.y, ground(p.x, p.z) + 1.2);
}

// ── HUD ──
function initials(n) { const m = String(n).replace(/[^A-Za-zА-Яа-яІіЇїЄєҐґ0-9]/g, ''); return (m[0] || '?').toUpperCase() + (m[1] || '').toLowerCase(); }
function hud() {
  const al = alive();
  $('so-alive').textContent = al.length - (G.sandbox ? 1 : 0);
  // кільце зони: скільки лишилось до наступного стискання
  const zt = $('so-zone-timer'), zl = $('so-zone-lbl'), ring = $('sf-zone-ring');
  let frac = 0;
  if (G.phase !== 'fight') { zt.textContent = G.phase === 'outro' ? '★' : '—'; zl.textContent = G.phase === 'outro' ? 'финиш' : 'зона'; }
  else if (G.zone && G.zone.anim) { zt.textContent = '!'; zl.textContent = 'сжимается'; frac = 1; }
  else { const left = Math.max(0, G.zoneNext - G.fightT); zt.textContent = Math.ceil(left); zl.textContent = G.zone ? 'до сжатия' : 'до зоны'; frac = 1 - left / (G.zone ? 15 : 14); }
  ring.style.transform = 'scaleX(' + clamp(frac, 0, 1).toFixed(3) + ')';
  ring.classList.toggle('hot', !!(G.zone && G.zone.anim));
  // рядок портретів (оновлюємо 4 рази на секунду)
  G.rosterT -= 1 / 60;
  if (G.rosterT <= 0 && !G.sandbox) { G.rosterT = 0.25; renderRoster(); }
  // картка бійця в кадрі
  const f = G.cam.focus, fc = $('so-focus');
  if (f && G.phase !== 'outro') {
    fc.classList.add('show'); fc.classList.toggle('dead', !f.alive);
    if (fc._nick !== f.nick) { fc._nick = f.nick; $('sf-hero-nick').textContent = f.nick; $('sf-hero-av').innerHTML = avatarHtml(f.nick); fc.style.setProperty('--pc', BR3.cssOf(f.nick)); }
    const hp = Math.max(0, Math.round(f.hp));
    const hb = $('sf-hero-hp'); hb.style.width = hp + '%'; hb.className = hp > 50 ? '' : hp > 25 ? 'mid' : 'low';
    const g = $('sf-hero-hpg'); const gw = parseFloat(g.style.width) || 100; g.style.width = Math.max(hp, gw - 0.6) + '%';   // «тінь» втраченого HP повільно наздоганяє
    $('sf-hero-hptxt').textContent = f.alive ? hp : 'ВЫБЫЛ';
    $('sf-hero-k').textContent = f.kills; $('sf-hero-d').textContent = Math.round(f.dmg);
  } else fc.classList.remove('show');
  $('so-cam-name').textContent = G.cam.mode === 'overview' ? 'поле боя' : (f ? f.nick : '—');
  $('so-auto-btn').classList.toggle('on', !G.cam.manual && G.cam.mode !== 'overview');
  $('so-overview-btn').classList.toggle('on', G.cam.mode === 'overview');
  $('so-fps-btn').classList.toggle('on', !!G.cam.fps && G.cam.mode !== 'overview');
  $('royale-shootout').classList.toggle('sf-fps', !!G.cam.fpsNow);
  $('so-speed-btn').classList.toggle('on', G.speed > 1);
  if (G.sandbox) { const me = G.fighters[0], a = $('sf-ammo'); $('sf-ammo-n').textContent = me.ammo; a.classList.toggle('rl', me.reload > 0); a.classList.toggle('low', me.ammo <= 6); }
}
// аватарка з Kick (/api/avatar/нік); поки вантажиться або її нема — буква на кольоровому тлі
function avatarHtml(nick) {
  return '<span class="sf-av-l">' + esc(initials(nick)) + '</span><img alt="" loading="lazy" src="/api/avatar/' + encodeURIComponent(nick) + '" onload="if(this.naturalWidth)this.classList.add(\'ok\')" onerror="this.remove()">';
}
function renderRoster() {
  // аватарки будуються один раз на бій (без повторних запитів), далі лише оновлюються HP/кіли/порядок
  if (!G.rosterEls) {
    G.rosterEls = G.fighters.map((f, i) => {
      const el = document.createElement('div'); el.className = 'sf-pt'; el.dataset.i = i; el.title = f.nick;
      el.style.setProperty('--pc', f.css || (f.css = BR3.cssOf(f.nick)));
      el.innerHTML = '<div class="sf-pt-av">' + avatarHtml(f.nick) + '</div><em></em><i><b></b></i>';
      return el;
    });
    const L = $('sf-roster-l'), R = $('sf-roster-r'); L.innerHTML = ''; R.innerHTML = '';
    G.rosterMore = document.createElement('div'); G.rosterMore.className = 'sf-pt sf-more';
  }
  // живі — спереду (за кілами), мертві — сірі; до 10 аватарок з кожного боку, решта — «+N»
  const list = G.fighters.map((f, i) => ({ f, i })).sort((a, b) => (b.f.alive - a.f.alive) || (b.f.kills - a.f.kills) || (a.i - b.i));
  const MAX = 10, half = Math.min(MAX, Math.ceil(list.length / 2));
  const L = $('sf-roster-l'), R = $('sf-roster-r');
  list.forEach(({ f, i }, k) => {
    const el = G.rosterEls[i], box = k < half ? L : (k < half + MAX ? R : null);
    if (!box) { if (el.parentNode) el.parentNode.removeChild(el); return; }
    if (el.parentNode !== box) box.appendChild(el);
    el.style.order = k;
    el.classList.toggle('dead', !f.alive); el.classList.toggle('foc', f === G.cam.focus);
    el.querySelector('b').style.width = (clamp(f.hp / 100, 0, 1) * 100).toFixed(0) + '%';
    const em = el.querySelector('em'); em.textContent = f.kills || ''; em.style.display = f.kills ? '' : 'none';
  });
  const rest = list.length - Math.min(list.length, half + MAX);
  if (rest > 0) { G.rosterMore.textContent = '+' + rest; G.rosterMore.style.order = 999; if (G.rosterMore.parentNode !== R) R.appendChild(G.rosterMore); }
  else if (G.rosterMore.parentNode) G.rosterMore.parentNode.removeChild(G.rosterMore);
}
// великі анонси подій по центру
function announce(kicker, name, tone) {
  mpEvent(['a', kicker, name || '', tone || '']);
  const a = $('sf-announce'); if (!a) return;
  $('sf-ann-k').textContent = kicker; $('sf-ann-n').textContent = name || '';
  a.className = 'sf-announce ' + (tone || ''); void a.offsetWidth; a.classList.add('show');
  clearTimeout(a._t); a._t = setTimeout(() => a.classList.remove('show'), 2200);
}
function addFeed(by, T, kind) {
  const ico = kind === 'boom' ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="6"/><path d="M15 7l3-3M17 4h3v3"/></svg>' : kind === 'zone' ? '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>' : kind === 'head' ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M3 10h13l3-2h2v4h-3l-2 2H9l-1 4H5l1-4H3z"/></svg>';
  mpEvent(['k', by && by !== T ? G.fighters.indexOf(by) : -1, G.fighters.indexOf(T), kind]);
  G.feed.unshift({ a: by && by !== T ? by.nick : null, b: T.nick, ico, kind, t: performance.now(), id: (G.feedId = (G.feedId || 0) + 1) });
  G.feed = G.feed.slice(0, 6);
  renderFeed();
  // анонси: перша кров, серії, дуель
  const left = alive().length;
  if (!G.firstBlood && by && by !== T) { G.firstBlood = true; announce('ПЕРВАЯ КРОВЬ', by.nick, 'red'); }
  else if (by && by !== T) {
    by.streak = (G.t - (by.lastKillT || -99) < 4.5) ? (by.streak || 1) + 1 : 1; by.lastKillT = G.t;
    if (by.streak === 2) announce('ДВОЙНОЕ УБИЙСТВО', by.nick, 'gold');
    else if (by.streak === 3) announce('ТРОЙНОЕ УБИЙСТВО', by.nick, 'gold');
    else if (by.streak >= 4) announce('НЕУДЕРЖИМ', by.nick, 'purple');
    else if (kind === 'head' && left > 2) announce('В ГОЛОВУ', by.nick + ' → ' + T.nick, 'white');
  }
  if (left === 2 && !G.sandbox) { const [a, b] = alive(); setTimeout(() => { if (G && alive().length === 2) announce('ДУЭЛЬ', a.nick + '  vs  ' + b.nick, 'white'); }, 700); }
}
function renderFeed() {
  const el = $('so-killfeed'); if (!el) return;
  el.innerHTML = (G ? G.feed : []).map((x, k) => '<div class="sf-kf' + (k === 0 && performance.now() - x.t < 400 ? ' new' : '') + '" style="opacity:' + (1 - k * 0.12).toFixed(2) + '">' +
    (x.a ? '<b style="--pc:' + BR3.cssOf(x.a) + '">' + esc(x.a) + '</b>' : '<b class="sf-kf-env">' + (x.kind === 'zone' ? 'зона' : 'взрыв') + '</b>') +
    '<i class="sf-kf-' + (x.kind || 'rifle') + '">' + x.ico + '</i><span>' + esc(x.b) + '</span></div>').join('');
}
const _lp = { x: 0, y: 0, z: 0 }, _lv = new THREE.Vector3();
function drawLabels() {
  const Lb = W.labels, c = Lb.begin(); if (!G) return;
  const items = [];
  for (const f of G.fighters) {
    if (!f.alive) {
      const age = G.t - (f.diedT || 0); if (age > 2.5) continue;
      if (Lb.project(W.camera, _lv.set(f.x, f.y + 2.0, f.z), _lp)) items.push({ x: _lp.x, y: _lp.y - age * 12, z: _lp.z, f, dead: 1, a: 1 - age / 2.5 });
      continue;
    }
    if (G.phase === 'outro') continue;
    if (G.cam.fpsNow && f === G.cam.fpsOf) continue;   // свій нік над камерою не малюємо
    if (Lb.project(W.camera, _lv.set(f.x, f.y + 2.55 * S_SOLD, f.z), _lp)) items.push({ x: _lp.x, y: _lp.y, z: _lp.z, f });
  }
  items.sort((a, b) => b.z - a.z);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
  for (const it of items) {
    const f = it.f, foc = f === G.cam.focus;
    c.globalAlpha = it.a == null ? 1 : it.a;
    c.font = '600 ' + (foc ? 15 : 13) + 'px Oswald, Manrope, system-ui, sans-serif';
    c.lineWidth = 3; c.strokeStyle = 'rgba(9,11,13,0.9)';
    const txt = it.dead ? '✕ ' + f.nick : f.nick;
    c.strokeText(txt, it.x, it.y - 10); c.fillStyle = it.dead ? '#ff6b5c' : (foc ? '#fff' : 'rgba(255,255,255,0.86)'); c.fillText(txt, it.x, it.y - 10);
    if (!it.dead) {
      const hp = clamp(f.hp / 100, 0, 1), Wb = foc ? 62 : 50, Hb = 4, x0 = Math.round(it.x - Wb / 2), y0 = Math.round(it.y);
      c.fillStyle = 'rgba(9,11,13,0.85)'; c.fillRect(x0 - 1, y0 - 1, Wb + 2, Hb + 2);
      c.fillStyle = hp > 0.5 ? '#f2f4f5' : hp > 0.25 ? '#ffb62e' : '#ff4d3d'; c.fillRect(x0, y0, Wb * hp, Hb);
      c.fillStyle = 'rgba(9,11,13,0.85)'; for (let k = 1; k < 5; k++) c.fillRect(x0 + Math.round(Wb * k / 5) - 1, y0, 1, Hb);
      c.fillStyle = f.css || (f.css = BR3.cssOf(f.nick)); c.fillRect(x0 - 1, y0 + Hb + 1, Wb + 2, 2);
    }
  }
  // числа урону: спливають над ціллю й тануть за 0.9 с
  if (G.pops && G.pops.length) {
    G.pops = G.pops.filter(p => G.t - p.t < 0.9);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of G.pops) {
      const a = (G.t - p.t) / 0.9;
      if (!Lb.project(W.camera, _lv.set(p.x, p.y + 2.3 + a * 1.1, p.z), _lp)) continue;
      c.globalAlpha = 1 - a * a;
      c.font = '700 ' + (p.head ? 21 : 16) + 'px Oswald, Manrope, system-ui, sans-serif'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(9,11,13,0.9)';
      const txt = '-' + p.v + (p.head ? '!' : '');
      c.strokeText(txt, _lp.x, _lp.y); c.fillStyle = p.zone ? '#b48cff' : p.head ? '#ffb62e' : '#ff4d3d'; c.fillText(txt, _lp.x, _lp.y);
    }
  }
  c.globalAlpha = 1;
}

// ── керування камерою ──
function focusNext(dir) {
  if (!G) return;
  const al = alive(); if (!al.length) return;
  let i = al.indexOf(G.cam.focus); i = (i + (dir || 1) + al.length) % al.length;
  G.cam.focus = al[i]; G.cam.manual = true; G.cam.mode = 'follow';
}
function toggleOverview() { if (!G) return; G.cam.mode = G.cam.mode === 'overview' ? 'follow' : 'overview'; }
function toggleFly() { if (!G) return; G.cam.manual = false; G.cam.mode = 'follow'; G.cam.sw = 0; }
// «від першої особи»: очима бійця, на якому стоїть камера (PREV/NEXT, портрети й «Авто» працюють як завжди)
function toggleFps() { if (!G) return; G.cam.fps = !G.cam.fps; if (G.cam.fps) { G.cam.mode = 'follow'; vmEnsure(); } }

// гвинтівка в кадрі для виду «від першої особи» — та сама модель, що й у фіналіста на /play (fpgun.glb); рукави — кольором бійця
let VM = null;
function vmEnsure() {
  if (VM) return;
  VM = { ready: false };
  BR3.loadGLB('fpgun.glb').then(gun => {
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
    sc.add(new THREE.HemisphereLight(0xe6f0ff, 0x6a5a48, 0.7)); const dl = new THREE.DirectionalLight(0xfff0d8, 0.85); dl.position.set(-1.2, 2, 1.4); sc.add(dl);
    const tint = { value: new THREE.Color(1, 1, 1) }, mat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 42, specular: 0x4a4a4a });
    mat.onBeforeCompile = sh => {
      sh.uniforms.uTint = tint;
      sh.vertexShader = 'uniform vec3 uTint;\n' + sh.vertexShader.replace('#include <color_vertex>',
        '#include <color_vertex>\n#ifdef USE_COLOR\n  vColor.xyz = color.xyz;\n  if (color.r > 0.97 && color.g < 0.03 && color.b > 0.97) vColor.xyz = uTint;\n#endif');
    };
    mat.customProgramCacheKey = () => 'rso-vm';
    const g = new THREE.Group(); gun.scene.updateMatrixWorld(true);
    let magMesh = null;
    gun.scene.traverse(o => {
      if (!o.isMesh) return;
      const m = new THREE.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), mat); g.add(m);
      for (let a = o; a; a = a.parent) if (/^FP_Mag/.test(a.name)) magMesh = m;   // магазин — окремо: випадає під час перезарядки
    });
    // спалах: схрещені «промені» на дулі + коротке світло на зброю
    const fc = document.createElement('canvas'); fc.width = fc.height = 64; const fx2 = fc.getContext('2d');
    const gr = fx2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,200,90,0.85)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
    fx2.fillStyle = gr; fx2.fillRect(0, 0, 64, 64);
    const fmat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide });
    const fl = new THREE.Group();
    for (const [sx, sy, rz] of [[0.34, 0.1, 0], [0.34, 0.1, Math.PI / 2], [0.2, 0.2, 0.6]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), fmat); q.rotation.z = rz; fl.add(q); }
    fl.position.set(0, 0.004, -0.8); fl.visible = false; g.add(fl);
    const li = new THREE.PointLight(0xffc860, 0, 3); li.position.set(0, 0.05, -0.7); g.add(li);
    sc.add(g); Object.assign(VM, { scene: sc, cam, g, tint, mag: magMesh, flash: fl, light: li, ads: 0, spr: 0, rp: -1, ready: true });
  }, () => {});
}
function sstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function vmDraw(rdt) {
  const f = G.cam.fpsOf; if (!VM || !VM.ready || !f) return;
  const c = VM.cam; if (c.aspect !== W.camera.aspect) { c.aspect = W.camera.aspect; c.updateProjectionMatrix(); }
  VM.tint.value.copy(f.col);
  // гойдання — за пройденим шляхом (f.ph), у стрибку завмирає
  const spd = Math.hypot(f.vx || 0, f.vz || 0), mv = f.jy > 0 ? 0 : Math.min(1, spd / 5), ph = (f.ph || 0) * 0.45;
  const kick = Math.max(0, 1 - (G.t - (f.shotAt == null ? -9 : f.shotAt)) / 0.11);
  VM.ads += ((f.ads ? 1 : 0) - VM.ads) * Math.min(1, rdt * 12); VM.spr += ((f.sprint ? 1 : 0) - VM.spr) * Math.min(1, rdt * 8);
  const A = VM.ads, S = VM.spr * (1 - A), sw = (1 - 0.7 * A) * mv;
  // перезарядка (як на сторінці гравця): нахил зброї → магазин униз → новий магазин → затвор; звуки — у такт
  const rp = f.reload > 0 ? clamp(1 - f.reload / RELOAD_T, 0, 1) : -1;
  if (VM.rpOf !== f) { VM.rpOf = f; VM.rp = rp; }
  if (rp >= 0) {
    if (VM.rp < 0) BR3.snd('br-ads', 0.4, 1.15);
    if (VM.rp < 0.2 && rp >= 0.2) BR3.snd('br-magout', 0.5); if (VM.rp < 0.58 && rp >= 0.58) BR3.snd('br-magin', 0.55); if (VM.rp < 0.82 && rp >= 0.82) BR3.snd('br-bolt', 0.5);
  }
  VM.rp = rp;
  const bump = (m, w) => rp < 0 ? 0 : Math.exp(-Math.pow((rp - m) / w, 2));
  const tilt = rp < 0 ? 0 : sstep(0, 0.13, rp) * (1 - sstep(0.87, 1, rp)), mOut = bump(0.22, 0.07), mIn = bump(0.6, 0.06), bolt = bump(0.84, 0.05);
  // кидок гранати: зброя на мить іде вниз-убік (рука «кидає»)
  const nk = clamp((G.t - (f.nadeAt == null ? -9 : f.nadeAt)) / 0.5, 0, 1), nd = nk < 1 ? Math.sin(nk * Math.PI) : 0;
  VM.g.position.set(0.2 * (1 - A) + Math.sin(ph) * 0.008 * sw - S * 0.1 - tilt * 0.03 + nd * 0.05,
    -0.2 + 0.088 * A + Math.abs(Math.cos(ph)) * 0.008 * sw - kick * 0.012 - S * 0.07 - tilt * 0.075 - mOut * 0.03 + mIn * 0.028 - nd * 0.13,
    -0.66 + 0.16 * A + kick * (0.08 - 0.035 * A) + S * 0.06 + bolt * 0.045);
  VM.g.rotation.set(kick * (0.2 - 0.1 * A) + S * 0.18 + tilt * 0.3 - mIn * 0.07 + bolt * 0.05 - nd * 0.35, S * 0.8 + tilt * 0.34 + nd * 0.3, S * 0.32 + tilt * 0.62);
  if (VM.mag) { const out = rp < 0 ? 0 : sstep(0.18, 0.3, rp) * (1 - sstep(0.5, 0.6, rp)); VM.mag.position.set(0, -out * 0.26, out * 0.05); VM.mag.visible = out < 0.97; }
  { const on = G.t - (f.shotAt == null ? -9 : f.shotAt) < 0.045; VM.flash.visible = on; VM.light.intensity = on ? 2.5 : 0; if (on) { VM.flash.rotation.z = Math.random() * 3; VM.flash.scale.setScalar((0.8 + Math.random() * 0.5) * (1 - 0.45 * A)); } }
  W.R.autoClear = false; W.R.clearDepth(); W.R.render(VM.scene, c); W.R.autoClear = true;
}

function stop() {
  mpSend({ t: 'roster', phase: 'off', finalists: [] });
  const root = $('royale-shootout');
  if (root) root.classList.remove('visible', 'sf-island', 'sf-sbx-on', 'sf-locked', 'sf-free', 'sf-fps');
  LOC.free = false;
  if (G && G.sandbox && document.pointerLockElement === root && document.exitPointerLock) { try { document.exitPointerLock(); } catch (e) {} }
  const lobby = document.getElementById('royale-overlay'); if (lobby) lobby.classList.remove('rl-final-on');
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  const w = G && G.winner;
  if (W && G) {
    // прибрати фінал зі спільної сцени
    if (G.nades) G.nades.forEach(n => W.scene.remove(n.mesh));
    G.fighters.forEach(removeSoldier);
    dropInst(W.crateInst); dropInst(W.barrelInst); W.crateInst = []; W.barrelInst = [];
    W.fx.clear(); W.planks.clear(); W.rings.count = 0; W.wall.visible = false; W.spot.intensity = 0;
    if (W.labels) W.labels.begin();
  }
  lobbyHide(false);
  if (RV.L) BR3.focusSun(RV.L.sun, 0, 0, 122);
  // переможець у лобі стоїть там, де виграв
  if (w && typeof RV !== 'undefined' && RV.vis) { const v = RV.vis.get(w.nick); if (v) { v.x = v.tx = w.x; v.z = v.tz = w.z; v.y = rlStand(w.x, w.z); } }
  if (G && G.onWinner && !G.winner) { const cb = G.onWinner; G.onWinner = null; G = null; try { cb(null); } catch (e) {} return; }
  G = null;
}

// ══ МУЛЬТИПЛЕЄР ФІНАЛУ: фіналісти грають самі зі своїх сторінок (/play?c=<канал>) ══
// Перед боєм — екран очікування з посиланням і списком фіналістів; стрімер тисне «СТАРТ».
// Хто привʼязався кодом у чаті — керує своїм бійцем (input через реле /ws/play), решта — боти.
// Бій рахує ЦЯ панель; гравцям летить state ~15 разів/с.
const MP = { ws: null, room: null, joined: new Set(), inputs: new Map(), retry: 0, sendT: 0, shots: [], events: [] };
function mpUrl() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/play'; }
function mpLink() { return location.origin + '/play?c=' + encodeURIComponent(MP.room || 'main') + (MP.key ? '&k=' + MP.key : ''); }
// ключ фіналу: кожен фінал — нове посилання; старе після цього не пускає (реле /ws/play звіряє ключ)
function mpNewKey() {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789', b = new Uint8Array(6); crypto.getRandomValues(b);
  MP.key = Array.from(b, v => A[v % A.length]).join(''); MP.copiedAt = 0;
}
function mpCopyLink() {
  const url = mpLink(), done = () => { MP.copiedAt = performance.now(); mpLobbyRender(); setTimeout(mpLobbyRender, 1700); };
  const old = () => { try { const t = document.createElement('textarea'); t.value = url; t.style.cssText = 'position:fixed;left:-99px;top:0;opacity:0'; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch (e) { /* не вийшло — посилання лишається на екрані, його можна виділити */ } };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, old); else old();
}
function mpSend(o) { if (MP.ws && MP.ws.readyState === 1) { try { MP.ws.send(JSON.stringify(o)); } catch (e) { /* ок */ } } }
function mpConnect() {
  if (MP.ws && MP.ws.readyState <= 1) return;
  let ws; try { ws = new WebSocket(mpUrl()); } catch (e) { return; }
  MP.ws = ws;
  ws.onopen = () => { MP.retry = 0; mpSend({ t: 'hello', role: 'host' }); };
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'hosted') { MP.room = m.room; MP.joined = new Set((m.list || []).map(n => String(n).toLowerCase())); if (G) { mpRoster(); mpLobbyRender(); } }
    else if (m.t === 'joined' || m.t === 'left') {
      MP.joined = new Set((m.list || []).map(n => String(n).toLowerCase()));
      if (m.t === 'left') MP.inputs.delete(String(m.nick).toLowerCase());
      if (G) {
        const f = G.fighters.find(x => x.nick.toLowerCase() === String(m.nick).toLowerCase());
        if (f && G.phase !== 'lobby') { f.human = m.t === 'joined' && f.alive; if (!f.human) { f.path = null; f.think = 0; } }
        if (m.t === 'joined' && G.phase !== 'lobby' && G.mapMsg) mpSend(G.mapMsg);
        mpLobbyRender();
      }
    } else if (m.t === 'input') MP.inputs.set(String(m.nick).toLowerCase(), Object.assign(m, { at: performance.now() }));
  };
  ws.onclose = () => { MP.ws = null; if (G) setTimeout(mpConnect, Math.min(5000, 600 * (++MP.retry))); };
}
function mpFighterList() { return G.fighters.map((f, i) => ({ nick: f.nick, idx: i, col: '#' + f.col.getHexString(), hp: Math.round(f.hp) })); }
function mpRoster() { if (G) mpSend({ t: 'roster', key: MP.key || undefined, phase: G.phase === 'lobby' ? 'wait' : G.phase === 'outro' ? 'end' : 'fight', finalists: mpFighterList() }); }
function mpMap() {
  const r2 = v => Math.round(v * 100) / 100;
  G.mapMsg = { t: 'map', cx: CX, cz: CZ, ar: AR, hr: AR + HUMAN_OUT,
    bx: (G.boxes || []).filter(b => !b.dead && !b.soft).map(b => [r2(b.x), r2(b.z), r2(b.w), r2(b.d), b.t === 'crate' ? b.id : -1, r2(b.h), b.rot ? +b.rot.toFixed(3) : 0]),   // перешкоди — гравець рахує зіткнення в себе так само
    crates: G.crates.map(c => [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2), +c.rot.toFixed(3), c.s]), finalists: mpFighterList() };
  mpSend(G.mapMsg);
}
// постріл / подія — у найближчий state (гравці малюють трасери й вибухи в себе)
function mpShot(f, to, hit) { if (G && G.fighters) MP.shots.push([G.fighters.indexOf(f), +to.x.toFixed(2), +to.y.toFixed(2), +to.z.toFixed(2), hit ? 1 : 0]); }
function mpEvent(e) { MP.events.push(e); }
const MAG = 30, RELOAD_T = 2.0;   // магазин гравця і час перезарядки (с ігрового часу)
// таймер зони для HUD гравців — те саме, що бачить стрімер: [текст, підпис, частка 0..1, стискається]
function mpZoneTimer() {
  if (G.phase !== 'fight') return [G.phase === 'outro' ? '★' : '—', G.phase === 'outro' ? 'финиш' : 'зона', 0, 0];
  if (G.zone && G.zone.anim) return ['!', 'сжимается', 1, 1];
  const left = Math.max(0, G.zoneNext - G.fightT);
  return [String(Math.ceil(left)), G.zone ? 'до сжатия' : 'до зоны', +(1 - left / (G.zone ? 15 : 14)).toFixed(3), 0];
}
const ANIM_CODE = { Idle: 0, Run_Gun: 1, Idle_Shoot: 2, Run_Shoot: 3, Death: 4, Wave: 5, HitReact: 6 };
function mpState(rdt) {
  // поки стрімер не натиснув «СТАРТ» — стану бою немає (інакше сторінка гравця перемикалась на бій без карти: камера під землею)
  if (!MP.ws || MP.ws.readyState !== 1 || !MP.joined.size || G.phase === 'lobby' || G.sandbox) { MP.shots.length = 0; MP.events.length = 0; return; }
  MP.sendT -= rdt; if (MP.sendT > 0) return; MP.sendT = 1 / 15;
  const r2 = v => Math.round(v * 100) / 100;
  const Z = G.zone;
  mpSend({ t: 'state', ph: G.phase, cd: G.phase === 'count' ? G.countN : 0, ft: r2(G.fightT || 0),
    f: G.fighters.map(f => [r2(f.x), r2(f.y + (f.human && f.jy > 0 ? f.jy : 0)), r2(f.z), r2(f.yaw), Math.max(0, Math.round(f.hp)), f.alive ? 1 : 0, ANIM_CODE[f.actName] || 0, f.human ? 1 : 0, f.kills,
      f.crouch ? 1 : 0, f.ammo == null ? -1 : f.ammo, f.reload > 0 ? 1 : 0, Math.round(f.dmg || 0), f.nades == null ? 1 : f.nades]),
    zt: mpZoneTimer(), sp: G.speed * G.slow,
    z: Z ? [r2(Z.x), r2(Z.z), r2(Z.r)] : null,
    n: G.nades.map(n => [r2(n.p.x), r2(n.p.y), r2(n.p.z)]),
    cr: G.boxes ? G.boxes.filter(b => b.t === 'crate' && b.dead).map(b => b.id) : [],
    s: MP.shots.splice(0), e: MP.events.splice(0),
    w: G.winner ? G.fighters.indexOf(G.winner) : -1 });
}
// ── екран очікування на стрімі: посилання, хто зайшов, «СТАРТ» ──
function mpLobbyRender() {
  const el = $('sf-mp'); if (!el || !G) return;
  if (G.phase !== 'lobby') { el.classList.remove('on'); return; }
  el.classList.add('on');
  const link = mpLink().replace(/^https?:\/\//, ''), copied = performance.now() - (MP.copiedAt || -1e9) < 1600;
  const rows = G.fighters.map(f => { const on = MP.joined.has(f.nick.toLowerCase());
    return '<div class="sf-mp-p' + (on ? ' on' : '') + '" style="--pc:#' + f.col.getHexString() + '"><i></i><span>' + esc(f.nick) + '</span><b>' + (on ? 'в игре' : 'бот') + '</b></div>'; }).join('');
  const n = G.fighters.filter(f => MP.joined.has(f.nick.toLowerCase())).length;
  el.innerHTML = '<div class="sf-mp-card"><div class="sf-mp-k">ФИНАЛ · ИГРАЙ САМ</div>' +
    '<div class="sf-mp-t">Финалисты, заходите:</div><button type="button" class="sf-mp-link' + (copied ? ' ok' : '') + '" id="sf-mp-link" title="Нажми, чтобы скопировать ссылку"><span>' + esc(link) + '</span><em>' + (copied ? 'скопировано' : 'нажми — скопируется') + '</em></button>' +
    '<div class="sf-mp-h">Открой ссылку и напиши в чат код, который она покажет. Кто не зашёл — за того играет бот.</div>' +
    '<div class="sf-mp-list">' + rows + '</div>' +
    '<button type="button" class="sf-mp-go" id="sf-mp-go">СТАРТ' + (n ? ' · игроков ' + n : ' · все боты') + '</button></div>';
  $('sf-mp-go').onclick = () => mpStartFight();
  $('sf-mp-link').onclick = mpCopyLink;
}
function mpOpenLobby() {
  mpNewKey();   // новий фінал — нове посилання
  mpConnect();
  G.phase = 'lobby';
  mpRoster(); mpLobbyRender();
  // бот кидає посилання в чат (якщо в стрімера є токен бота); на екрані стріму посилання видно завжди
  const nicks = G.fighters.map(f => '@' + f.nick).join(' ');
  const send = () => fetch('/api/royale/announce', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '🎯 ФИНАЛ! ' + nicks + ' — играйте сами: ' + mpLink() + ' (откройте ссылку и напишите код в чат)' }) }).catch(() => {});
  if (MP.room) send(); else setTimeout(send, 1200);
}
function mpStartFight() {
  if (!G || G.phase !== 'lobby') return;
  for (const f of G.fighters) { f.human = MP.joined.has(f.nick.toLowerCase()); f.ammo = MAG; f.reload = 0; f.jy = 0; f.jvy = 0; f.jn = null; f.sprint = f.ads = false; }
  G.phase = 'intro'; G.t = 0;
  $('sf-mp').classList.remove('on');
  mpRoster(); mpMap();
}
// керування живим гравцем: рух, приціл, вогонь, граната
function mpInput(f) { if (f.local) return locInput(); const m = MP.inputs.get(f.nick.toLowerCase()); return m && performance.now() - m.at < 1500 ? m : null; }
// ── стрільба гравця ──
// Куля летить туди, куди дивиться приціл, у межах розкиду: він малий через приціл (ПКМ) і стоячи, більший із рук, на бігу, у стрибку
// та росте з довгою чергою (перехрестя на екрані показує його розмір). Урон сталий: голова / тулуб / ноги — без «кубика» на влучання.
const FIRE_DT = 0.1, DMG_HEAD = 40, DMG_BODY = 16, DMG_LEG = 11;
function bloomNow(f) { return (f.bloom || 0) * Math.exp(-(G.t - (f.bloomT || 0)) * 5); }
function spreadOf(f) {
  let sp = f.ads ? 0.0035 : 0.013;
  if (f.moving) sp *= f.ads ? 1.4 : 1.7;
  if (f.crouch) sp *= 0.75;
  if (f.jy > 0.05) sp *= 3;
  return sp + bloomNow(f);
}
// найближче влучання променя в бійця: кулі-«хітбокси» голова / тулуб / ноги
const HB_UP = [[1.72, 0.27, 'head'], [1.28, 0.4, 'body'], [0.88, 0.4, 'body'], [0.42, 0.34, 'leg']], HB_CR = [[1.24, 0.27, 'head'], [0.82, 0.42, 'body'], [0.36, 0.36, 'leg']];
function scanHit(f, ox, oy, oz, dx, dy, dz, al) {
  let best = null;
  for (const e of al) {
    if (e === f) continue;
    for (const hb of (e.crouch ? HB_CR : HB_UP)) {
      const vx = e.x - ox, vy = e.y + hb[0] - oy, vz = e.z - oz, t = vx * dx + vy * dy + vz * dz;
      if (t < 0.3 || t > 120) continue;
      const px = vx - dx * t, py = vy - dy * t, pz = vz - dz * t;
      if (px * px + py * py + pz * pz > hb[1] * hb[1]) continue;
      if (!best || t < best.t) best = { e, t, part: hb[2] };
      break;
    }
  }
  return best;
}
function hitMark(head, killed) {
  const el = $('sf-hitm'); if (!el) return;
  el.classList.toggle('head', !!head); el.classList.toggle('kill', !!killed); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  BR3.snd('br-hit', 0.35, head ? 1.4 : 1.1); if (head) BR3.snd('br-ping', 0.4, 0.95 + rnd() * 0.1); if (killed) BR3.snd('br-kill', 0.55);
}
function shotDamage(blk, f) {   // куля в ящик / бочку
  if (blk.b.t === 'crate') { blk.b.hp -= 10; if (blk.b.hp <= 0) breakCrate(blk.b, _dir); }
  else if (blk.b.t === 'barrel') { blk.b.hp -= 9; if (blk.b.hp <= 0) explodeBarrel(blk.b, f); }
}
function humanShoot(f, al) {
  const inp = mpInput(f);
  f.target = null;
  // ціль — найближчий ворог у конусі прицілу (ширина конуса ≈ силует бійця на цій відстані) і в зоні видимості
  let best = null, bd = 1e9;
  if (!f.local) for (const e of al) {
    if (e === f) continue;
    const d = Math.hypot(e.x - f.x, e.z - f.z); if (d > 40) continue;
    const da = Math.abs(angD(Math.atan2(e.x - f.x, e.z - f.z), f.yaw));
    if (da > Math.max(0.07, Math.atan(0.75 / d))) continue;
    if (d < bd && losFine(f, e)) { bd = d; best = e; }
  }
  // FPS: гравець бачить у себе ціль під прицілом — віримо його екрану (компенсація затримки), якщо ціль справді видно й кут розумний
  f.fpsAim = false;
  if (inp && inp.tg >= 0 && !f.local) {
    const e = G.fighters[inp.tg];
    if (e && e.alive && e !== f) {
      const d = Math.hypot(e.x - f.x, e.z - f.z), da = Math.abs(angD(Math.atan2(e.x - f.x, e.z - f.z), f.yaw));
      if (d < 90 && da < 0.5 + Math.atan(1.2 / Math.max(1, d)) && losFine(f, e)) { best = e; bd = d; f.fpsAim = true; }
    }
  }
  f.target = best;
  if (!inp) return;
  if (inp.nade && f.nadeCd <= 0 && (f.nades == null || f.nades > 0)) { if (f.nades != null && !G.sandbox) f.nades--; const nd = f.local ? clamp(14 + LOC.pitch * 24, 5, 30) : 13; throwNade(f, f.x + Math.sin(f.yaw) * nd, f.z + Math.cos(f.yaw) * nd); f.nadeCd = f.local ? 2.5 : 9; }
  if (f.local) LOC.nade = false;
  if (!inp.fire || f.fireCd > 0 || f.reload > 0 || f.sprint) return;   // на спринті зброя опущена
  if (f.ammo <= 0) { f.reload = RELOAD_T; return; }
  f.ammo--; if (f.ammo <= 0) f.reload = RELOAD_T;   // останній патрон — одразу перезарядка
  f.fireCd = FIRE_DT;
  const sp = spreadOf(f);
  f.bloom = Math.min(0.022, bloomNow(f) + (f.ads ? 0.0016 : 0.003)); f.bloomT = G.t;   // черга «розходиться», пауза збирає її назад
  muzzle(f, _mz);
  f.shotAt = G.t;
  BR3.snd('br-shot', 0.4, 0.92 + rnd() * 0.16, 35);
  if (f.local) {
    // «прогулянка»: чесний промінь з очей у напрямку прицілу + розкид; влучає в те, що першим трапилось на шляху
    const ra = rnd() * TAU, rr = sp * Math.sqrt(rnd()), pt = clamp(LOC.pitch + rr * Math.sin(ra), -1.5, 1.5), yw = f.yaw + rr * Math.cos(ra) / Math.max(0.3, Math.cos(LOC.pitch));
    const cp = Math.cos(pt), dx = Math.sin(yw) * cp, dy = Math.sin(pt), dz = Math.cos(yw) * cp;
    const ox = f.x, oy = eyeY(f) + 0.12 + (f.jy > 0 ? f.jy : 0), oz = f.z;
    const h = scanHit(f, ox, oy, oz, dx, dy, dz, al), R = h ? h.t : 110;
    const ex = ox + dx * R, ey = oy + dy * R, ez = oz + dz * R;
    const blk = rayFine(ox, oy, oz, ex, ey, ez);
    let u = blk ? blk.t : 1, gnd = false;
    for (let k = 1, n = Math.max(8, Math.ceil(R / 0.6)); k <= n; k++) { const q = k / n; if (q >= u) break; if (oy + dy * R * q < ground(ox + dx * R * q, oz + dz * R * q)) { u = q; gnd = true; break; } }
    _dir.set(dx, dy, dz); muzzleFx(f, _mz, _dir);
    _to.set(ox + dx * R * u, oy + dy * R * u, oz + dz * R * u);
    W.fx.tracer(_mz, _to);
    if (h && u >= 1) {
      const head = h.part === 'head', was = h.e.alive;
      W.fx.star(_to);
      damage(h.e, (head ? DMG_HEAD : h.part === 'leg' ? DMG_LEG : DMG_BODY) * (R > 45 ? Math.max(0.6, 1 - (R - 45) / 120) : 1), f, head ? 'head' : 'rifle', _dir.clone());
      hitMark(head, was && !h.e.alive);
    } else if (gnd) { if (R * u > 2.2) W.fx.hit(_to, new THREE.Vector3(0, 1, 0)); }   // впритул хмарка пилу закривала б увесь екран
    else if (blk) { if (R * u > 2.2) W.fx.hit(_to, null); shotDamage(blk, f); }
    // віддача: приціл іде вгору й трохи вбік; коли черга скінчилась — повертається (sbxTick)
    const rk = (f.ads ? 0.6 : 1) * (f.crouch ? 0.8 : 1) * (f.jy > 0.05 ? 1.5 : 1), kp = (0.0085 + rnd() * 0.004) * rk;
    LOC.pitch = clamp(LOC.pitch + kp, -1.35, 1.35); LOC.rec = (LOC.rec || 0) + kp * 0.75;
    LOC.yaw += (rnd() - 0.5) * 0.007 * rk + (LOC.recSide || 0) * 0.0025 * rk; if (rnd() < 0.2) LOC.recSide = rnd() < 0.5 ? -1 : 1;
    return;
  }
  const d = best ? bd : 30;
  let tx = f.x + Math.sin(f.yaw) * d, tz = f.z + Math.cos(f.yaw) * d, ty = best ? chestY(best) : f.y + 1.2;
  if (best) { tx = best.x; tz = best.z; }
  else if (inp.pitch != null) { const cp = Math.cos(inp.pitch); tx = f.x + Math.sin(f.yaw) * cp * 60; tz = f.z + Math.cos(f.yaw) * cp * 60; ty = eyeY(f) + 0.12 + Math.sin(inp.pitch) * 60; }   // повз усіх — куля летить туди, куди дивиться приціл
  _dir.set(tx - _mz.x, ty - _mz.y, tz - _mz.z).normalize();
  muzzleFx(f, _mz, _dir);
  const blk = rayFine(_mz.x, _mz.y, _mz.z, tx, ty, tz);
  if (blk && blk.b !== best) {
    _to.set(_mz.x + (tx - _mz.x) * blk.t, _mz.y + (ty - _mz.y) * blk.t, _mz.z + (tz - _mz.z) * blk.t);
    W.fx.tracer(_mz, _to); W.fx.hit(_to, null); mpShot(f, _to, 0);
    shotDamage(blk, f);
    return;
  }
  if (best) {
    let p, head;
    if (f.fpsAim) {
      // приціл гравця на цілі: влучає, якщо розкид на цій відстані вкладається в силует (зблизька й через приціл — завжди)
      head = !!inp.head; const R = head ? 0.27 : 0.42;
      p = clamp(Math.pow(R / Math.max(0.001, d * sp), 2), 0.1, 1);
    } else {
      // ціль лише «в конусі» (телефон без точного наведення): як раніше — шанс падає з відстанню й на бігу
      p = 0.8 * Math.max(0.35, 1 - d / 55); if (f.moving) p *= 0.85; if (best.crouch) p *= 0.8; if (f.jy > 0.05) p *= 0.6;
      head = rnd() < 0.08;
    }
    if (rnd() < p) {
      _to.set(best.x + (rnd() - 0.5) * 0.3, head ? best.y + (best.crouch ? 1.3 : 1.75) : chestY(best) + (rnd() - 0.5) * 0.3, best.z + (rnd() - 0.5) * 0.3);
      W.fx.tracer(_mz, _to); W.fx.star(_to); mpShot(f, _to, 1);
      damage(best, (head ? DMG_HEAD : DMG_BODY) * (d > 45 ? Math.max(0.6, 1 - (d - 45) / 120) : 1), f, head ? 'head' : 'rifle', _dir.clone());
      return;
    }
  }
  // повз: куля проходить поруч із ціллю (у межах розкиду), а не «кудись убік»
  const ms = best ? Math.max(0.5, d * sp * 1.6) : 1.1;
  const miss = new THREE.Vector3((rnd() - 0.5) * 2 * ms, (rnd() - 0.5) * ms, (rnd() - 0.5) * 2 * ms);
  _to.set(tx, ty, tz).add(miss); const ext = _to.clone().sub(_mz).normalize().multiplyScalar(4); _to.add(ext); _to.y = Math.max(ground(_to.x, _to.z) + 0.02, _to.y);
  W.fx.tracer(_mz, _to); mpShot(f, _to, 0);
}


// ══ «ПРОГУЛЯНКА ПО ОСТРОВУ» (лише на локальному сервері): стрімер сам бігає всім островом від першої особи —
// подивитись карту й текстури, постріляти, покидати гранати, додати ботів. Це той самий бій фіналу, тільки поле —
// увесь острів, зони й переможця немає, а бійцем керують клавіатура й миша цієї сторінки (LOC замість пакетів /ws/play).
const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const LOC = { rlAt: 0, tapAt: 0, free: false, ex: 0.5, ey: 0.5, keys: {}, yaw: 0, pitch: 0, fire: false, ads: false, jn: 0, nade: false, sens: 0.0022, inp: { tg: -1 }, bound: false };
function sbxLocked() { return LOC.free || document.pointerLockElement === $('royale-shootout'); }
// Запасний режим, коли браузер не дає захопити мишу (вбудований перегляд, iframe): обзор — рухом миші,
// а біля країв екрана камера довертається сама, тож можна крутитися на всі 360°.
function sbxFree(on) {
  const root = $('royale-shootout');
  LOC.free = !!on; LOC.ex = LOC.ey = 0.5;
  root.classList.toggle('sf-free', LOC.free); root.classList.toggle('sf-locked', sbxLocked());
  if (!sbxLocked()) LOC.fire = LOC.ads = false;
}
function sbxLock() {
  const root = $('royale-shootout');
  if (!root.requestPointerLock) { sbxFree(true); return; }
  let pr; try { pr = root.requestPointerLock(); } catch (er) { sbxFree(true); return; }
  // запасний режим — лише коли захоплення миші заборонене взагалі (вбудований перегляд); після Esc браузер секунду
  // відмовляє й у звичайній вкладці — тоді просто чекаємо наступного кліку
  if (pr && pr.catch) pr.catch(er => { if (G && G.sandbox && er && (er.name === 'SecurityError' || er.name === 'NotSupportedError')) sbxFree(true); });
}
function locInput() {
  const k = LOC.keys, I = LOC.inp, lk = sbxLocked();
  let fw = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0), r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
  const L = Math.hypot(fw, r); if (L > 1) { fw /= L; r /= L; }
  const sy = Math.sin(LOC.yaw), cy = Math.cos(LOC.yaw);
  I.mx = sy * fw - cy * r; I.mz = cy * fw + sy * r; I.aim = LOC.yaw; I.pitch = LOC.pitch;
  I.fire = (LOC.fire || performance.now() - LOC.tapAt < 90) && lk;   // короткий клік теж дає постріл, навіть якщо кнопку відпущено до наступного кадру
  I.ads = LOC.ads && lk; I.nade = LOC.nade; I.tg = -1;
  I.cr = !!(k.ControlLeft || k.ControlRight || k.KeyC); I.sp = !!(k.ShiftLeft || k.ShiftRight) && fw > 0.5; I.jn = LOC.jn; I.rl = !!k.KeyR || performance.now() - LOC.rlAt < 150;
  return I;
}
function sbxBind() {
  if (LOC.bound) return; LOC.bound = true;
  const root = $('royale-shootout'), on = () => !!(G && G.sandbox);
  addEventListener('keydown', e => {
    if (!on()) return;
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    LOC.keys[e.code] = true;
    if (!e.repeat) {
      if (e.code === 'Space') LOC.jn++;
      else if (e.code === 'KeyG' || e.code === 'KeyQ') LOC.nade = true;
      else if (e.code === 'KeyR') LOC.rlAt = performance.now();   // короткий дотик до R теж рахується
      else if (e.code === 'KeyB') sbxAddBots(1);
      else if (e.code === 'KeyN') sbxAddBots(5);
      else if (e.code === 'KeyK') sbxClearBots();
      else if (e.code === 'Escape' && LOC.free) sbxFree(false);
    }
    if (e.code === 'Space' || e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'ShiftLeft' || e.code.indexOf('Arrow') === 0) e.preventDefault();
  });
  addEventListener('keyup', e => { LOC.keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in LOC.keys) LOC.keys[k] = false; LOC.fire = LOC.ads = false; });
  root.addEventListener('mousedown', e => {
    if (!on() || (e.target.closest && e.target.closest('button'))) return;
    if (!sbxLocked()) { sbxLock(); return; }
    if (e.button === 0) { LOC.fire = true; LOC.tapAt = performance.now(); } else if (e.button === 2) LOC.ads = true; else if (e.button === 1) { LOC.nade = true; e.preventDefault(); }
  });
  addEventListener('mouseup', e => { if (e.button === 0) LOC.fire = false; else if (e.button === 2) LOC.ads = false; });
  root.addEventListener('contextmenu', e => { if (on()) e.preventDefault(); });
  addEventListener('mousemove', e => {
    if (!on() || !sbxLocked()) return;
    const mx = clamp(e.movementX || 0, -150, 150), my = clamp(e.movementY || 0, -150, 150), sn = LOC.sens * (LOC.ads ? 0.55 : 1);
    LOC.yaw -= mx * sn; LOC.pitch = clamp(LOC.pitch - my * sn, -1.35, 1.35);
    if (LOC.free) { LOC.ex = e.clientX / innerWidth; LOC.ey = e.clientY / innerHeight; }
  });
  document.addEventListener('mouseleave', () => { LOC.ex = LOC.ey = 0.5; });
  document.addEventListener('pointerlockerror', () => { if (on()) sbxFree(true); });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === root && LOC.free) sbxFree(false); root.classList.toggle('sf-locked', sbxLocked()); if (!sbxLocked()) LOC.fire = LOC.ads = false; });
}
function sandbox(spawn) {
  if (!IS_LOCAL) return false;
  start([{ nick: 'Ты', startHP: 100 }], { sandbox: true, spawn: spawn || { x: 0, z: 0 } });
  return true;
}
function sbxBegin() {
  const me = G.fighters[0];
  me.human = true; me.local = true; me.ammo = MAG; me.reload = 0; me.jy = 0; me.jvy = 0; me.jn = 0; me.sprint = me.ads = false;
  LOC.yaw = me.yaw; LOC.pitch = 0; LOC.rec = 0; LOC.recSide = 0; LOC.jn = 0; LOC.free = false; LOC.nade = LOC.fire = LOC.ads = false; for (const k in LOC.keys) LOC.keys[k] = false;
  G.phase = 'fight'; G.t = 0; G.fightT = 0; G.zoneNext = 1e9; G.botN = 0; G.sunX = 1e9; G.sunZ = 1e9; G.firstBlood = true;
  G.cam.fps = true; G.cam.manual = true; G.cam.mode = 'follow'; G.cam.focus = me; vmEnsure();
  sbxBind();
}
// вільне місце за rMin…rMax метрів від гравця (для ботів і для повернення після «смерті»)
function sbxSpot(me, rMin, rMax) {
  for (let t = 0; t < 80; t++) { const a = rnd() * TAU, r = rMin + rnd() * (rMax - rMin), x = me.x + Math.cos(a) * r, z = me.z + Math.sin(a) * r; if (cellFree(x, z) && cellFree(x + 0.8, z) && cellFree(x - 0.8, z) && cellFree(x, z + 0.8) && cellFree(x, z - 0.8)) return { x, z }; }
  return null;
}
function sbxAddBots(n) {
  if (!G || !G.sandbox) return;
  const me = G.fighters[0];
  for (let k = 0; k < n; k++) {
    if (G.fighters.filter(f => f.alive && !f.local).length >= 40) break;   // більше — уже гальмує (кожен боєць — окремий скелет)
    const p = sbxSpot(me, 16, 42); if (!p) continue;
    const f = newFighter({ nick: 'Бот ' + (++G.botN), startHP: 100 }, p.x, p.z, Math.atan2(me.x - p.x, me.z - p.z));
    W.fx.dust(new THREE.Vector3(f.x, f.y, f.z), 0.5);
  }
}
function sbxClearBots() {
  if (!G || !G.sandbox) return;
  const me = G.fighters[0];
  for (const f of G.fighters) if (f !== me) removeSoldier(f);
  G.fighters = [me]; me.target = null;
}
// тебе «вибили» — без екрана поразки: повне здоров'я й перенос на 25–45 м убік, прогулянка триває
function sbxRespawn(T, by, kind) {
  if (by && by !== T) by.kills++;
  addFeed(by, T, kind);
  const p = sbxSpot(T, 25, 45);
  if (p) { T.x = p.x; T.z = p.z; T.y = T.gy = ground(p.x, p.z); }
  T.hp = 100; T.ammo = MAG; T.reload = 0; T.vx = T.vz = 0; T.jy = 0; T.jvy = 0; T.zoneAcc = 0;
  for (const f of G.fighters) if (f.target === T) { f.target = null; f.lastSeen = null; f.think = 0; }
  announce('ТЕБЯ ВЫБИЛИ', by && by !== T ? by.nick : '', 'red');
}
function sbxTick(dt) {
  const me = G.fighters[0];
  if (LOC.free) {   // курсор біля краю — камера довертається
    const ez = 0.2, ax = LOC.ex < ez ? (ez - LOC.ex) / ez : LOC.ex > 1 - ez ? -(LOC.ex - 1 + ez) / ez : 0, ay = LOC.ey < 0.12 ? (0.12 - LOC.ey) / 0.12 : LOC.ey > 0.9 ? -(LOC.ey - 0.9) / 0.1 : 0;
    LOC.yaw += ax * 2.6 * dt; LOC.pitch = clamp(LOC.pitch + ay * 1.1 * dt, -1.35, 1.35);
  }
  if (LOC.rec > 0.0002) { const r = LOC.rec * (1 - Math.exp(-dt * 6)); LOC.pitch = clamp(LOC.pitch - r, -1.35, 1.35); LOC.rec -= r; }   // віддача «відпускає»
  { const el = $('sf-xh'), gap = me.ads ? 0 : clamp(2 + spreadOf(me) * 420 + (me.sprint ? 6 : 0), 3, 26); LOC.gap = (LOC.gap || 6) + (gap - (LOC.gap || 6)) * Math.min(1, dt * 16);
    if (el) { el.style.setProperty('--g', LOC.gap.toFixed(1) + 'px'); el.classList.toggle('ads', !!me.ads); } }
  // вибиті боти зникають за кілька секунд; різкі тіні їдуть за гравцем
  if (G.fighters.some(f => !f.alive && G.t - f.diedT > 7)) G.fighters = G.fighters.filter(f => f.alive || G.t - f.diedT <= 7 || (removeSoldier(f), false));
  if (RV.L && Math.hypot(me.x - G.sunX, me.z - G.sunZ) > 14) { G.sunX = me.x; G.sunZ = me.z; BR3.focusSun(RV.L.sun, me.x, me.z, 48); }
}

window.RSO = { start, stop, focusNext, toggleOverview, toggleFly, toggleFps, sandbox, stats: () => G && G.stats,
  // для перевірок у «прогулянці»: де стоїть гравець і скільки клітинок сітки ботів вільні навколо точки
  me: () => { const f = G && G.sandbox && G.fighters[0]; return f ? { x: f.x, y: f.y, z: f.z, gy: f.gy, jy: f.jy || 0, yaw: f.yaw, pitch: LOC.pitch, reload: f.reload, ammo: f.ammo, hp: f.hp } : null; },
  navFree: (x, z) => !!(G && G.nav && cellFree(x, z)),
  all: () => G ? G.fighters : [],   // для замірів поведінки ботів у тестах (лише читання)
  foes: () => G && G.sandbox ? G.fighters.slice(1).map(f => ({ x: f.x, y: f.y, z: f.z, hp: f.hp, alive: f.alive, crouch: !!f.crouch })) : [] };
})();
