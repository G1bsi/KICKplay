// Частинки: пил від приземлень, іскри від ударів, уламки воріт, конфеті на фініші. Один InstancedMesh на все.
// Показуємо лише для свого гравця та кількох найближчих до камери — решті вони не потрібні.

const THREE = window.THREE;
const N = 260, CONF = [0xff6b6b, 0xffd43b, 0x51cf66, 0x4dabf7, 0xb197fc, 0xf783ac];

export class Fx {
  constructor(scene) {
    this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), N);
    this.m.frustumCulled = false; scene.add(this.m);
    this.p = Array.from({ length: N }, () => ({ life: 0 })); this.i = 0;
    const z = new THREE.Matrix4().makeScale(0, 0, 0), c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < N; i++) { this.m.setMatrixAt(i, z); this.m.setColorAt(i, c); }
  }
  one(x, y, z, vx, vy, vz, life, size, color, g = 12, grow = 0) {
    const p = this.p[this.i]; C.setHex(color); this.m.setColorAt(this.i, C); this.m.instanceColor.needsUpdate = true;
    this.i = (this.i + 1) % N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, size, g, grow, r: Math.random() * 6 });
  }
  dust(x, y, z, n = 6, sp = 2) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; this.one(x, y + 0.08, z, Math.cos(a) * sp, 0.6 + Math.random(), Math.sin(a) * sp, 0.45, 0.16, 0xffffff, 1.5, 0.5); } }
  burst(x, y, z, n, sp, colors, size = 0.14) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, u = Math.random(); this.one(x, y, z, Math.cos(a) * sp * u, sp * (0.4 + Math.random() * 0.8), Math.sin(a) * sp * u, 0.7 + Math.random() * 0.5, size, colors[i % colors.length]); } }
  confetti(x, y, z, n = 40) { for (let i = 0; i < n; i++) this.one(x + (Math.random() - 0.5) * 10, y + 3.5 + Math.random() * 1.5, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 3, 1.6 + Math.random(), 0.13, CONF[i % CONF.length], 4); }
  update(dt) {
    for (let i = 0; i < N; i++) {
      const p = this.p[i]; if (p.life <= 0) continue;
      p.life -= dt; p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += dt * 9;
      const k = p.life > 0 ? (p.size + p.grow * (1 - p.life / p.max)) * Math.min(1, p.life / p.max * 3) : 0;
      E.set(p.r, p.r * 0.7, 0); Q.setFromEuler(E); V.set(p.x, p.y, p.z); S.set(k, k, k); M.compose(V, Q, S); this.m.setMatrixAt(i, M);
    }
    this.m.instanceMatrix.needsUpdate = true;
  }
}
const C = new THREE.Color(), V = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4();
