// Сцена рівня: усе збирається з описів ядра (L.solids, L.hazards) — окремих моделей немає.
// Кольори за правилом читабельності: безпечне — біле, блакитне, світло-жовте; небезпечне — червоне, фіолетове,
// кислотно-зелене; фініш — золота арка зі стрічкою, що пульсує. Матеріали матові («пластик і пінопласт»), тіней немає.

import { topAt, hazardAt } from '../core/sim.js';
const THREE = window.THREE;

const COL = { start: 0xffeaa0, safe: 0xeef7ff, rail: 0x6fc0ff, tramp: 0xffd43b, finish: 0xfff3c9, arch: 0xffc234, ramp: 0xd8ecff };
const GATE = hp => hp <= 8 ? 0xa6f03c : hp <= 16 ? 0xb46bff : 0xff4d5e;   // зелені — тонкі, фіолетові — середні, червоні — товсті
const HAZ = 0xff4d5e, HAZ2 = 0xa45bff, FRAME = 0x7a5cff;

// одиничний куб: верх світлий, боки темніші — без текстур видно об'єм
function boxGeo() {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal, c = [];
  for (let i = 0; i < p.count; i++) { const v = n.getY(i) > 0.5 ? 1 : n.getY(i) < -0.5 ? 0.5 : (p.getY(i) > 0 ? 0.8 : 0.62); c.push(v, v, v); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}
function label(text, w = 512, h = 128, bg = '#ff4fa3') {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '900 86px Unbounded, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; return t;
}

export class World {
  constructor(scene) {
    this.scene = scene; this.root = null;
    scene.background = new THREE.Color(0xcfeeff); scene.fog = new THREE.Fog(0xd6f1ff, 90, 380);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9dcff, 0.95));
    const sun = new THREE.DirectionalLight(0xfff3dd, 0.7); sun.position.set(-30, 80, -40); scene.add(sun);
    // небо: світлий обрій, блакитний зеніт
    const sg = new THREE.SphereGeometry(420, 24, 12), sp = sg.attributes.position, sc = [], a = new THREE.Color(0xeaf8ff), b = new THREE.Color(0x86cdff), t = new THREE.Color();
    for (let i = 0; i < sp.count; i++) { t.copy(a).lerp(b, Math.max(0, Math.min(1, sp.getY(i) / 300))); sc.push(t.r, t.g, t.b); }
    sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    this.sky = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); scene.add(this.sky);
    // «море» піни далеко внизу й хмарки
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbdf0e3 })); sea.position.y = -15; scene.add(sea);
    const cl = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), 90), m = new THREE.Matrix4(); let n = 0;
    for (let i = 0; i < 18; i++) {
      const cx = (i % 2 ? 1 : -1) * (38 + (i * 37) % 70), cz = -40 + i * 17, cy = -8 + (i * 13) % 26;
      for (let k = 0; k < 5; k++) { const r = 4 + ((i + k * 3) % 4) * 1.4; m.makeScale(r * 1.5, r * 0.8, r).setPosition(cx + (k - 2) * 4.2, cy + (k % 2) * 1.5, cz + (k % 3) * 2); cl.setMatrixAt(n++, m); }
    }
    cl.frustumCulled = false; scene.add(cl);
  }

  build(sim) {
    if (this.root) { this.scene.remove(this.root); this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const root = this.root = new THREE.Group(), L = sim.L; this.scene.add(root);
    this.L = L; this.pends = []; this.spins = []; this.fans = []; this.gates = new Map(); this.tramps = [];
    const lam = o => new THREE.MeshLambertMaterial(o), M = new THREE.Matrix4(), C = new THREE.Color();

    // брили одним InstancedMesh + блакитний кант уздовж безпечних плит
    const boxes = L.solids.filter(s => s.kind !== 'gate' && s.top1 === undefined), safe = boxes.filter(s => s.kind === 'safe' || s.kind === 'start');
    const im = new THREE.InstancedMesh(boxGeo(), lam({ vertexColors: true }), boxes.length + safe.length * 2); let n = 0;
    for (const s of boxes) { M.makeScale(s.w, s.h, s.d).setPosition(s.x, s.top - s.h / 2, s.z); im.setMatrixAt(n, M); im.setColorAt(n++, C.setHex(COL[s.kind] || COL.safe)); }
    for (const s of safe) for (const k of [-1, 1]) { M.makeScale(0.28, 0.1, s.d).setPosition(s.x + k * (s.w / 2 - 0.14), s.top + 0.03, s.z); im.setMatrixAt(n, M); im.setColorAt(n++, C.setHex(0x58b9ff)); }
    im.frustumCulled = false; root.add(im);
    // батути: жовта подушка у блакитній рамі
    for (const s of L.solids.filter(s => s.kind === 'tramp')) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.5, 0.5, s.d + 0.1), lam({ color: 0x4dabf7 })); ring.position.set(s.x, s.top - 0.3, s.z); root.add(ring);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.5, 0.12, s.d - 0.5), lam({ color: 0xffe066 })); pad.position.set(s.x, s.top, s.z); root.add(pad);
      this.tramps.push({ s, pad, k: 0 });
    }
    // похилі плити
    for (const s of L.solids.filter(s => s.top1 !== undefined)) {
      const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, z0 = s.z - s.d / 2, z1 = s.z + s.d / 2, b = s.bot, v = [], c = [];
      const P = [[x0, b, z0], [x1, b, z0], [x1, b, z1], [x0, b, z1], [x0, s.top, z0], [x1, s.top, z0], [x1, s.top1, z1], [x0, s.top1, z1]];
      const quad = (i, j, k, l, sh) => { for (const q of [i, j, k, i, k, l]) { v.push(...P[q]); c.push(sh, sh, sh); } };
      quad(4, 7, 6, 5, 1); quad(0, 1, 2, 3, 0.5); quad(0, 4, 5, 1, 0.7); quad(3, 2, 6, 7, 0.7); quad(0, 3, 7, 4, 0.7); quad(1, 5, 6, 2, 0.7);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
      root.add(new THREE.Mesh(g, lam({ vertexColors: true, color: COL.ramp })));
    }

    // рухомі перешкоди
    const ballG = new THREE.SphereGeometry(1, 20, 14), armG = new THREE.CylinderGeometry(0.11, 0.11, 1, 8), postG = new THREE.CylinderGeometry(0.22, 0.26, 1, 10);
    const red = lam({ color: HAZ }), violet = lam({ color: HAZ2 }), frame = lam({ color: FRAME }), white = lam({ color: 0xffffff }), acid = lam({ color: 0xa6f03c });
    for (const h of L.hazards) {
      if (h.type === 'pend') {
        const g = new THREE.Group(); g.position.set(h.x, h.y, h.z);
        const arm = new THREE.Mesh(armG, white); arm.scale.y = h.len; arm.position.y = -h.len / 2; g.add(arm);
        const ball = new THREE.Mesh(ballG, red); ball.scale.setScalar(h.r); ball.position.y = -h.len; g.add(ball);
        const band = new THREE.Mesh(new THREE.TorusGeometry(h.r * 0.99, 0.1, 6, 20), white); band.position.y = -h.len; band.rotation.x = Math.PI / 2; g.add(band);
        root.add(g); this.pends.push({ h, g });
        const base = topBelow(sim, h), w = 5.4;   // рама: два стовпи й поперечина
        for (const k of [-1, 1]) { const p = new THREE.Mesh(postG, frame); p.scale.set(0.7, h.y - base + 0.3, 0.7); p.position.set(h.x + k * w, (h.y + base) / 2, h.z); root.add(p); }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 0.5, 0.3, 0.3), frame); beam.position.set(h.x, h.y + 0.1, h.z); root.add(beam);
      } else if (h.type === 'spin') {
        const g = new THREE.Group(), base = topBelow(sim, h); g.position.set(h.x, base, h.z);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.95, 14), frame); post.position.y = 0.47; g.add(post);
        const bar = new THREE.Group(); bar.position.y = h.y - base; g.add(bar);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r, h.len * 2, 10).rotateZ(Math.PI / 2), violet); bar.add(rod);
        for (const k of [-1, 1]) { const tip = new THREE.Mesh(new THREE.SphereGeometry(h.r * 1.5, 10, 8), acid); tip.position.x = k * h.len; bar.add(tip); }
        root.add(g); this.spins.push({ h, bar });
      } else if (h.type === 'fan') {
        const g = new THREE.Group(), x = h.x - h.fx * (h.w / 2 + 0.2); g.position.set(x, h.y + 1.5, h.z);
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3, h.d), violet); g.add(body);
        const blades = [];
        for (let k = 0; k < 2; k++) {
          const b = new THREE.Group(); b.position.set(h.fx * 0.66, 0.1, (k - 0.5) * h.d * 0.5);
          for (let q = 0; q < 3; q++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.34), acid); bl.position.y = 0.52; const piv = new THREE.Group(); piv.rotation.x = q * 2.094; piv.add(bl); b.add(piv); }
          g.add(b); blades.push(b);
        }
        root.add(g); this.fans.push({ h, blades });
      } else if (h.type === 'gate') {
        const s = h.solid, m = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.12, s.h, s.d), lam({ color: GATE(s.hp0) })); m.position.set(s.x, s.top - s.h / 2, s.z);
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: 0xffffff })); dot.position.set(0, 0.25, -s.d / 2 - 0.01); dot.rotation.y = Math.PI; m.add(dot);
        root.add(m); this.gates.set(s, { m, shake: 0, x: s.x });
      }
    }
    // смужки вітру
    const nw = this.fans.length * 14;
    this.wind = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.035, 0.035), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }), Math.max(1, nw));
    this.wind.count = nw; this.wind.frustumCulled = false; root.add(this.wind);

    // фініш: клітчаста лінія, поперечина арки, напис і стрічка, що пульсує
    const fy = L.finishY, fz = L.finishZ;
    const chk = new THREE.InstancedMesh(new THREE.BoxGeometry(0.75, 0.04, 0.75), lam({}), 32);
    for (let i = 0; i < 32; i++) { const cx = i % 16, r = Math.floor(i / 16); M.makeTranslation(-5.625 + cx * 0.75, fy + 0.02, fz - 0.375 + r * 0.75); chk.setMatrixAt(i, M); chk.setColorAt(i, C.setHex((cx + r) % 2 ? 0x1c2540 : 0xffffff)); }
    root.add(chk);
    const top = new THREE.Mesh(new THREE.BoxGeometry(13.6, 1.5, 0.9), lam({ color: COL.arch })); top.position.set(0, fy + 5.2, fz); root.add(top);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.25), new THREE.MeshBasicMaterial({ map: label('ФИНИШ', 720, 100) })); sign.position.set(0, fy + 5.2, fz - 0.47); sign.rotation.y = Math.PI; root.add(sign);
    this.ribbon = new THREE.Mesh(new THREE.BoxGeometry(12, 0.32, 0.12), new THREE.MeshBasicMaterial({ color: 0x35e0ff })); this.ribbon.position.set(0, fy + 4.2, fz); root.add(this.ribbon);
    for (const k of [-1, 1]) { const gl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.6, 0.2), this.ribbon.material); gl.position.set(k * 5.9, fy + 2.3, fz - 0.45); root.add(gl); }
    // позначки ліній на розвилці: кулі на стовпчиках між дорогами
    for (const x of [-6.25, 6.25]) {
      const p = new THREE.Mesh(postG, frame); p.scale.y = 2.4; p.position.set(x, 1.2, 39.4); root.add(p);
      const b = new THREE.Mesh(ballG, red); b.scale.setScalar(0.6); b.position.set(x, 2.7, 39.4); root.add(b);
    }
  }

  update(sim, t, dt) {
    for (const { h, g } of this.pends) g.rotation.z = hazardAt(h, t, TMP).a;
    for (const { h, bar } of this.spins) bar.rotation.y = -hazardAt(h, t, TMP).a;
    const M = MX; let n = 0;
    for (const { h, blades } of this.fans) {
      for (const b of blades) b.rotation.x = t * 14;
      for (let k = 0; k < 14; k++) {
        const u = (t * 0.9 + k * 0.173) % 1, x = h.x - h.fx * (h.w / 2 - 1) + h.fx * u * (h.w - 1.5);
        M.makeScale(0.5 + u, 1, 1).setPosition(x, h.y + 0.35 + ((k * 7) % 10) * 0.24, h.z - h.d / 2 + 0.4 + ((k * 5) % 14) / 14 * (h.d - 0.8)); this.wind.setMatrixAt(n++, M);
      }
    }
    this.wind.instanceMatrix.needsUpdate = true;
    for (const [s, g] of this.gates) {
      g.m.visible = s.alive;
      if (g.shake > 0) { g.shake -= dt; g.m.position.x = g.x + Math.sin(t * 70) * 0.06 * g.shake * 4; g.m.rotation.x = -0.12 * g.shake * 4; }
    }
    for (const tr of this.tramps) { tr.k = Math.max(0, tr.k - dt * 4); tr.pad.position.y = tr.s.top - Math.sin(tr.k * Math.PI) * 0.28; }
    const p = 0.5 + 0.5 * Math.sin(t * 6);
    this.ribbon.material.color.setRGB(0.2 + 0.8 * p, 0.88, 1 - 0.55 * p); this.ribbon.scale.y = 1 + p * 0.5;
  }
  ram(s) { const g = this.gates.get(s); if (g) g.shake = 0.25; }
  boing(x, z) { for (const tr of this.tramps) if (Math.abs(x - tr.s.x) < tr.s.w / 2 + 0.5 && Math.abs(z - tr.s.z) < tr.s.d / 2 + 0.5) tr.k = 1; }
}
const TMP = {}, MX = new THREE.Matrix4();
const topBelow = (sim, h) => { const g = sim.groundY(h.x, h.z, h.y, 0.2); return g === -Infinity ? 0 : g; };
