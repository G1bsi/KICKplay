/* ══════════════════════════════════════════════════════════════
   run-net.js — «Ледоход»: з'єднання з /ws/run, спільний годинник і чужі пінгвіни.
   Спільне для сторінки гравця й панелі стрімера.
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';
function Net(opts) {
  this.o = opts; this.ws = null; this.off = 0; this.rtt = 1e9; this.peers = new Map(); this.dead = false; this.retry = 0;
  this.connect();
}
// час сервера (мс): мінімальна затримка з кількох замірів
Net.prototype.now = function () { return Date.now() + this.off; };
Net.prototype.connect = function () {
  if (this.dead) return;
  const ws = this.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/run' + location.search);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    this.retry = 0; this.rtt = 1e9;
    this.send(this.o.hello());
    let k = 0; const ping = () => { if (ws !== this.ws || ws.readyState !== 1) return; this.send({ t: 'time', c: Date.now() }); if (++k < 6) setTimeout(ping, 250); };
    ping(); clearInterval(this.tp); this.tp = setInterval(() => { this.rtt *= 1.5; this.send({ t: 'time', c: Date.now() }); }, 10000);
    if (this.o.open) this.o.open();
  };
  ws.onmessage = e => {
    if (typeof e.data !== 'string') { this.pack(new DataView(e.data)); return; }
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.t === 'time') { const now = Date.now(), r = now - m.c; if (r <= this.rtt) { this.rtt = r; this.off = m.s - (m.c + now) / 2; } return; }
    if (m.t === 'left') { const p = this.peers.get(m.id); if (p) p.gone = true; }
    this.o.msg(m);
  };
  ws.onclose = e => {
    if (ws !== this.ws) return; clearInterval(this.tp);
    if (this.o.close) this.o.close(e.code);
    if (e.code === 4001 || e.code === 4003) return;   // відкрито в іншій вкладці / не той акаунт — не перепідключаємось
    setTimeout(() => this.connect(), Math.min(8000, 600 * Math.pow(1.6, this.retry++)));
  };
};
Net.prototype.send = function (o) { const w = this.ws; if (w && w.readyState === 1) w.send(typeof o === 'string' || o instanceof ArrayBuffer ? o : JSON.stringify(o)); };
Net.prototype.close = function () { this.dead = true; clearInterval(this.tp); try { this.ws.close(); } catch (e) { /* ок */ } };
// пачка: [1][n u16] + n × [id u16, x, y, z (int16 см), yaw u8, стан u8]
Net.prototype.pack = function (d) {
  if (d.byteLength < 3 || d.getUint8(0) !== 1) return;
  const n = d.getUint16(1, true), now = performance.now();
  for (let i = 0, o = 3; i < n && o + 10 <= d.byteLength; i++, o += 10) {
    const id = d.getUint16(o, true); if (id === this.o.me) continue;
    let p = this.peers.get(id); const x = d.getInt16(o + 2, true) / 100, y = d.getInt16(o + 4, true) / 100, z = d.getInt16(o + 6, true) / 100, yaw = d.getUint8(o + 8) / 255 * Math.PI * 2, st = d.getUint8(o + 9);
    if (!p) { p = { id, x, y, z, yaw, st, tx: x, ty: y, tz: z, tyaw: yaw, at: now, ph: Math.random() * 6 }; this.peers.set(id, p); }
    if (Math.hypot(x - p.tx, z - p.tz) > 6 || Math.abs(y - p.ty) > 4) { p.x = x; p.y = y; p.z = z; }   // телепорт (повернувся на прапорець)
    p.tx = x; p.ty = y; p.tz = z; p.tyaw = yaw; p.st = st; p.at = now; p.gone = false;
  }
};
// плавний рух до останньої відомої точки (пачки йдуть 10 разів/с)
Net.prototype.smooth = function (dt) {
  const k = 1 - Math.exp(-dt * 12), now = performance.now();
  for (const [id, p] of this.peers) {
    if (now - p.at > 6000) { this.peers.delete(id); continue; }
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += (p.tz - p.z) * k;
    let d = p.tyaw - p.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; p.yaw += d * k;
  }
};
// свій запис (8 байтів) для відправки
Net.enc = function (p, st) {
  const b = new ArrayBuffer(8), d = new DataView(b), c = v => Math.max(-32767, Math.min(32767, Math.round(v * 100)));
  let yaw = p.yaw % (Math.PI * 2); if (yaw < 0) yaw += Math.PI * 2;
  d.setInt16(0, c(p.x), true); d.setInt16(2, c(p.y), true); d.setInt16(4, c(p.z), true); d.setUint8(6, Math.round(yaw / (Math.PI * 2) * 255) & 255); d.setUint8(7, st);
  return b;
};
window.RunNet = Net;
})();
