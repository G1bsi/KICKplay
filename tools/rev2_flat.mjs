/* tools/rev2_flat.mjs — пласка заглушка сцени «Револьвера»: той самий інтерфейс, що в public/revolver2/stage.js, але на Canvas2D.
   Потрібна лише перевіркам (tools/rev2_test.mjs) і сторінці demo.html?stage=flat: хід гри, ніки й кнопки видно без відеокарти.
   log — усе, що гра просила в сцени, з часом: перевірки звіряють за ним звук і порядок дій. */
export async function createStage({ canvas, guns = 1, onProgress = () => {} }) {
  window.__stages = (window.__stages || 0) + 1;
  const c = canvas.getContext('2d'), log = [], S = { t: 0, guns, busy: false, lost: false, stats: { tris: 0, calls: 0 }, log }, K = Math.PI / 3;
  let W = 1, H = 1, idle = 0, cam = ['load', 'load'], light = 'off';
  const note = (...a) => { if (log.length < 4000) log.push([+S.t.toFixed(3), ...a]); };
  const G = [0, 1].map(k => ({ k, a: 0, da: 0, crane: 0, ham: 0, trg: 0, men: [], flash: 0, fl: 9, out: -1 }));
  const at = g => ({ x: W * (S.guns > 1 ? .27 + g.k * .46 : .54), y: H * .46, R: Math.min(H * .2, W / S.guns * .16) });
  function anchor(g, i, o) {
    const p = at(g), a = i * K + g.a; o.x = p.x - g.crane * p.R * 2.1 + Math.sin(a) * p.R * .8; o.y = p.y + (g.crane * .3 - Math.cos(a)) * p.R; o.r = p.R * .47; return o;
  }
  const api = g => ({
    get kick() { return g.fl < .61; },
    spin(r) { g.a = r; }, crane(v) { g.crane = v; }, hammer(v) { g.ham = v; }, trigger(v) { g.trg = v; },
    round(i, on) { g.men[i] = on ? { seat: g.men[i] ? g.men[i].seat : 1 } : null; note('round', g.k, i, !!on); },
    seat(i, v) { if (g.men[i]) g.men[i].seat = v; },
    fire(i) { g.flash = 1; g.fl = 0; g.out = i; note('fire', g.k, i, Math.round(-g.a / K) % 6); },
    anchor: (i, o) => anchor(g, i, o),
    reset() { Object.assign(g, { a: 0, da: 0, crane: 0, ham: 0, trg: 0, men: [], flash: 0, fl: 9, out: -1 }); note('reset', g.k); },
  });
  const A = G.map(api);
  function draw() {
    c.fillStyle = light === 'off' ? '#000' : '#12100e'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#1d1611'; c.fillRect(0, H * .78, W, H * .22);
    for (const g of G.slice(0, S.guns)) {
      const p = at(g), o = {};
      if (g.flash > .01) { c.fillStyle = 'rgba(255,214,150,' + g.flash * .5 + ')'; c.fillRect(S.guns > 1 ? g.k * W / 2 : 0, 0, W / S.guns, H); }
      c.fillStyle = '#23262b'; c.fillRect(p.x - p.R * .5, p.y - p.R * 1.95, p.R, p.R * .5);
      c.beginPath(); c.ellipse(p.x - g.crane * p.R * 2.1, p.y + g.crane * .3 * p.R, p.R * 1.35, p.R * 1.6, 0, 0, 7); c.fill();
      for (let i = 0; i < 6; i++) {
        anchor(g, i, o); const m = g.men[i];
        c.beginPath(); c.arc(o.x, o.y + (m ? (1 - m.seat) * p.R * 2 : 0), o.r, 0, 7); c.fillStyle = m ? '#b08a48' : '#0b0c0e'; c.fill();
        if (m) { c.beginPath(); c.arc(o.x, o.y + (1 - m.seat) * p.R * 2, o.r * .4, 0, 7); c.strokeStyle = '#6d5226'; c.lineWidth = 2; c.stroke(); }
      }
      c.fillStyle = '#8d9299'; const h = p.R * (1.75 + g.ham * .5); c.fillRect(p.x + p.R * .35, p.y - h, p.R * .3, p.R * .35);
    }
  }
  Object.assign(S, {
    ready: true, warm: async () => {}, gun: k => A[k], setGuns(n) { S.guns = n; }, dispose() { note('dispose'); S.dead = true; },
    resize() { const w = canvas.clientWidth || 1600, h = canvas.clientHeight || 900; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } W = w; H = h; },
    camera(n, s, k) { note('camera', n, k); if (k === undefined) cam = [n, n]; else cam[k] = n; }, light(n) { light = n; note('light', n); },
    frame(dt) {
      S.t += dt; idle += dt; let busy = false;
      for (const g of G) {
        if (g.a !== g.da) busy = true; g.da = g.a; g.fl += dt; if (g.fl > .15 && g.out >= 0) { g.men[g.out] = null; g.out = -1; }   // патрон пішов уперед — камора порожня
        g.flash *= Math.exp(-dt * 12); if (g.flash > .01) busy = true;
      }
      S.busy = busy; if (!busy && idle < 1 / 31) return false;
      idle = 0; draw(); return true;
    },
  });
  for (let k = 0; k < 5; k++) { onProgress((k + 1) / 5); await new Promise(r => setTimeout(r, createStage.slow || 5)); }
  S.resize(); return S;
}
