// Персонажі — «пухлики»: пухкі іграшкові звірята з великою головою й короткими лапками (власний дизайн).
// Один «скелет» на всіх: тулуб, голова, мордочка, вуха (4 породи), 4 лапки. Кожна частина — один InstancedMesh на весь
// натовп, тож 100 гравців — це 8 викликів малювання. Пози (біг, стрибок, ривок, падіння шкереберть) рахуються тут
// і на фізику не впливають.
//   • далі 28 м від камери анімація оновлюється 15 разів на секунду, далі 45 м — без лапок, мордочки й вух.

import { K } from '../core/sim.js';
const THREE = window.THREE;

export const SKINS = [0xff6b6b, 0xffa94d, 0xffd43b, 0xa9e34b, 0x51cf66, 0x38d9a9, 0x3bc9db, 0x4dabf7, 0x748ffc, 0xb197fc, 0xf783ac, 0xff8fab, 0xf8f9fa, 0x868e96];
const MAX = 100, PIV = 0.55, FAR_ANIM = 28, FAR_SIMPLE = 45;

// зшиває кілька фігур в одну геометрію з кольором у вершинах
function merge(parts) {
  const pos = [], nor = [], col = [], idx = []; let base = 0;
  for (const [g, c, m] of parts) {
    if (m) g.applyMatrix4(m);
    const p = g.attributes.position, n = g.attributes.normal, id = g.index;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c[0], c[1], c[2]); }
    for (let i = 0; i < id.count; i++) idx.push(id.getX(i) + base);
    base += p.count;
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); o.setIndex(idx);
  return o;
}
const M = (x, y, z, sx = 1, sy = sx, sz = sx, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)), new THREE.Vector3(sx, sy, sz));
const sph = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const G = v => [v, v, v];

function geos() {
  const body = merge([[sph(0.36, 16, 12), G(0.8), M(0, 0, 0, 1, 1.08, 0.92)], [sph(0.25), G(1), M(0, -0.03, 0.2, 1, 1.1, 0.55)], [sph(0.09, 8, 6), G(1), M(0, -0.12, -0.33)]]);
  const head = merge([[sph(0.38, 16, 12), G(0.86), M(0, 0, 0, 1.05, 0.95, 0.98)], [sph(0.16), G(1), M(0, -0.09, 0.29, 1.25, 0.8, 0.7)]]);
  const W = [1, 1, 1], B = [0.08, 0.08, 0.1], P = [1, 0.55, 0.62];
  const face = merge([[sph(0.085, 10, 8), W, M(-0.15, 0.06, 0.31)], [sph(0.085, 10, 8), W, M(0.15, 0.06, 0.31)], [sph(0.046, 8, 6), B, M(-0.15, 0.06, 0.375)], [sph(0.046, 8, 6), B, M(0.15, 0.06, 0.375)],
    [sph(0.042, 8, 6), B, M(0, -0.05, 0.4, 1.3, 0.9, 1)], [sph(0.06, 8, 6), P, M(-0.26, -0.07, 0.25, 1, 0.6, 0.5)], [sph(0.06, 8, 6), P, M(0.26, -0.07, 0.25, 1, 0.6, 0.5)]]);
  const cone = () => new THREE.ConeGeometry(0.14, 0.26, 10);
  const ears = [
    merge([[sph(0.13, 10, 8), G(0.8), M(-0.27, 0.28, 0)], [sph(0.13, 10, 8), G(0.8), M(0.27, 0.28, 0)]]),                                   // мишка-ведмедик
    merge([[sph(0.09, 10, 8), G(0.86), M(-0.15, 0.52, 0, 1, 3, 0.7, 0.18)], [sph(0.09, 10, 8), G(0.86), M(0.15, 0.52, 0, 1, 3, 0.7, -0.18)]]),   // зайчик
    merge([[cone(), G(0.8), M(-0.22, 0.38, 0, 1, 1, 1, 0.3)], [cone(), G(0.8), M(0.22, 0.38, 0, 1, 1, 1, -0.3)]]),                           // котик
    merge([[new THREE.CylinderGeometry(0.022, 0.022, 0.3, 6), G(0.5), M(0, 0.48, 0)], [sph(0.075, 10, 8), G(1), M(0, 0.66, 0)],
      [sph(0.08, 8, 6), G(0.6), M(-0.4, 0, 0, 0.6, 1, 1)], [sph(0.08, 8, 6), G(0.6), M(0.4, 0, 0, 0.6, 1, 1)]]),                             // роботик
  ];
  const limb = merge([[sph(0.13, 10, 8), G(0.68)]]);
  return { body, head, face, ears, limb };
}

export class Chars {
  constructor(scene) {
    const g = geos(), tint = () => new THREE.MeshLambertMaterial({ vertexColors: true });
    const im = (geo, mat, n = MAX) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; scene.add(m); return m; };
    this.mats = [tint(), tint(), tint(), new THREE.MeshLambertMaterial({ vertexColors: true })];
    this.body = im(g.body, this.mats[0]); this.head = im(g.head, this.mats[1]); this.limb = im(g.limb, this.mats[2], MAX * 4);
    this.face = im(g.face, this.mats[3]); this.ears = g.ears.map(e => im(e, this.mats[1]));
    this.shadow = im(new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x23406b, transparent: true, opacity: 0.22, depthWrite: false }));
    this.c = []; this.frame = 0; this.ghost = false;
    // позначка свого гравця
    this.mark = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff2f92 }));
    this.mark.visible = false; scene.add(this.mark);
  }

  // новий раунд: кому який колір і порода
  reset(players) {
    const n = players.length, col = new THREE.Color();
    this.c = players.map((p, i) => ({ kind: (p.skin >> 4) % 4, pitch: 0, tum: 0, roll: 0, ph: (i * 1.7) % 6.28, sq: 0, l: new Float32Array(12), init: false, far: 0 }));
    const per = [0, 0, 0, 0];
    players.forEach((p, i) => {
      col.setHex(SKINS[p.skin % SKINS.length]);
      this.body.setColorAt(i, col); this.head.setColorAt(i, col);
      for (let k = 0; k < 4; k++) this.limb.setColorAt(i * 4 + k, col);
      const c = this.c[i]; c.ei = per[c.kind]++; this.ears[c.kind].setColorAt(c.ei, col);
    });
    this.body.count = this.head.count = this.face.count = this.shadow.count = n; this.limb.count = n * 4;
    this.ears.forEach((e, k) => { e.count = per[k]; if (e.instanceColor) e.instanceColor.needsUpdate = true; });
    for (const m of [this.body, this.head, this.limb]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // перші секунди раунду гравці напівпрозорі (проходять одне крізь одного)
  setGhost(on) {
    if (on === this.ghost) return; this.ghost = on;
    for (const m of this.mats) { m.transparent = on; m.opacity = on ? 0.6 : 1; m.needsUpdate = true; }
  }

  land(i, v) { const c = this.c[i]; if (c) c.sq = Math.min(1, v / 14); }

  update(sim, alpha, dt, cam, meI, time) {
    const ps = sim.players, f = ++this.frame;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i], c = this.c[i]; if (!c) continue;
      if (p.warp) { p.warp = false; c.init = false; }
      const x = p.lx + (p.x - p.lx) * alpha, y = p.ly + (p.y - p.ly) * alpha, z = p.lz + (p.z - p.lz) * alpha;
      const d2 = (x - cam.x) ** 2 + (z - cam.z) ** 2;
      c.d2 = d2; c.x = x; c.y = y; c.z = z;
      const far = d2 > FAR_SIMPLE * FAR_SIMPLE ? 2 : d2 > FAR_ANIM * FAR_ANIM ? 1 : 0;
      // далекі оновлюють позу раз на 4 кадри (≈15 разів на секунду), по черзі
      if (far && c.init && (f + i) % 4 && far === c.far) continue;
      this.pose(p, c, i, x, y, z, far ? dt * 4 : dt, far, time, sim);
      c.far = far; c.init = true;
    }
    for (const m of [this.body, this.head, this.face, this.limb, this.shadow, ...this.ears]) m.instanceMatrix.needsUpdate = true;
    const me = this.c[meI];
    this.mark.visible = !!me;
    if (me) this.mark.position.set(me.x, me.y + 1.85 + Math.sin(time * 5) * 0.06, me.z), this.mark.rotation.y = time * 2;
  }

  pose(p, c, i, x, y, z, dt, far, time, sim) {
    const sp = Math.hypot(p.vx, p.vz), k = Math.min(1, sp / K.VMAX), L = c.l, st = p.state;
    let tp = 0, oy = 0, hx = 0.42, hy = 0.5, hzL = 0, hzR = 0, fyL = 0.09, fyR = 0.09, fzL = 0, fzR = 0, fx = 0.17, hyL = 0, hyR = 0;
    if (p.done && sp < 0.3) {          // радіє за фінішем
      oy = Math.abs(Math.sin(time * 6 + i)) * 0.22; hx = 0.44; hy = 1.02 + Math.sin(time * 9 + i) * 0.08;
    } else if (st === 'run' || st === 'getup') {
      c.ph += sp * dt * 2.3; const s = Math.sin(c.ph), co = Math.cos(c.ph);
      tp = st === 'getup' ? 0.35 : 0.17 * k; oy = Math.abs(s) * 0.045 * k;
      hzL = -s * 0.24 * k; hzR = s * 0.24 * k; hy = 0.5 + 0.04 * k;
      fzL = s * 0.26 * k; fzR = -s * 0.26 * k; fyL += Math.max(0, co) * 0.14 * k; fyR += Math.max(0, -co) * 0.14 * k;
      if (k < 0.05) oy = Math.sin(time * 3 + i) * 0.012;
    } else if (st === 'air') {
      tp = Math.max(-0.28, Math.min(0.3, -p.vy * 0.022)); hx = 0.47; hy = 0.82; fyL = 0.2; fyR = 0.14; fzL = 0.1; fzR = -0.08;
    } else if (st === 'dive' || st === 'prone') {
      tp = st === 'dive' ? 1.32 : 1.5; oy = st === 'prone' ? -0.17 : 0; hx = 0.22; hy = 1.24; fx = 0.15; fyL = fyR = 0.02; fzL = fzR = -0.05;
    } else {   // rag — летить шкереберть, лапки теліпаються
      const t = time * 1.0 + i;
      hx = 0.52; hyL = Math.sin(t * 17) * 0.25; hyR = Math.cos(t * 15) * 0.25; hy = 0.62; hzL = Math.sin(t * 13) * 0.25; hzR = -hzL;
      fx = 0.26; fyL = 0.12 + Math.cos(t * 15) * 0.14; fyR = 0.12 - Math.cos(t * 15) * 0.14; fzL = Math.sin(t * 11) * 0.25; fzR = -fzL;
    }
    if (st === 'rag') { c.tum += dt * (7 + sp * 0.9); c.pitch = c.tum; c.roll = Math.sin(c.tum * 0.7) * 0.7; }
    else {
      if (c.tum) { c.pitch = Math.atan2(Math.sin(c.tum), Math.cos(c.tum)); c.tum = 0; }
      const a = Math.min(1, dt * 14); c.pitch += (tp - c.pitch) * a; c.roll += (0 - c.roll) * a;
    }
    // приземлення: присів і розплющився
    c.sq = Math.max(0, c.sq - dt * 5); const sq = c.sq * c.sq;
    S.set(1 + sq * 0.22, 1 - sq * 0.3, 1 + sq * 0.22);
    if (st === 'air' && p.vy > 2) S.set(0.95, 1.07, 0.95);
    E.set(c.pitch, p.yaw, c.roll, 'YXZ'); Q.setFromEuler(E);
    const a2 = c.init ? Math.min(1, dt * 18) : 1, T = [-hx, hy + hyL, hzL, hx, hy + hyR, hzR, -fx, fyL, fzL, fx, fyR, fzR];
    for (let n = 0; n < 12; n++) L[n] += (T[n] - L[n]) * a2;
    const oyy = y + oy - (1 - S.y) * PIV;
    const put = (mesh, idx, lx, ly, lz, q, sx, sy, sz) => {
      V.set(lx * S.x, (ly - PIV) * S.y, lz * S.z).applyQuaternion(Q); V.x += x; V.y += oyy + PIV; V.z += z;
      S2.set(S.x * sx, S.y * sy, S.z * sz); MX.compose(V, q, S2); mesh.setMatrixAt(idx, MX);
    };
    const bob = far ? 0 : Math.sin(c.ph * 2) * 0.015 * k;
    put(this.body, i, 0, 0.45, 0, Q, 1, 1, 1);
    put(this.head, i, 0, 0.95 + bob, 0.02, Q, 1, 1, 1);
    const simple = far === 2, z0 = simple ? 0 : 1;
    put(this.face, i, 0, 0.95 + bob, 0.02, Q, z0, z0, z0);
    put(this.ears[c.kind], c.ei, 0, 0.95 + bob, 0.02, Q, z0, z0, z0);
    put(this.limb, i * 4, L[0], L[1], L[2], Q, z0, z0, z0); put(this.limb, i * 4 + 1, L[3], L[4], L[5], Q, z0, z0, z0);
    put(this.limb, i * 4 + 2, L[6], L[7], L[8], Q, 1.15 * z0, 0.78 * z0, 1.5 * z0); put(this.limb, i * 4 + 3, L[9], L[10], L[11], Q, 1.15 * z0, 0.78 * z0, 1.5 * z0);
    // тінь-пляма під гравцем (лише зблизька)
    if (far) { MX.makeScale(0, 0, 0); this.shadow.setMatrixAt(i, MX); }
    else {
      const gy = p.onGround ? p.y : sim.groundY(x, z, y + 0.3, 0.1), h = y - gy;
      if (gy === -Infinity || h > 9) MX.makeScale(0, 0, 0);
      else { const s = 1 / (1 + h * 0.35); V.set(x, gy + 0.03, z); S2.set(s, 1, s); MX.compose(V, QI, S2); }
      this.shadow.setMatrixAt(i, MX);
    }
  }
}
const V = new THREE.Vector3(), S = new THREE.Vector3(), S2 = new THREE.Vector3(), Q = new THREE.Quaternion(), QI = new THREE.Quaternion(), E = new THREE.Euler(), MX = new THREE.Matrix4();
