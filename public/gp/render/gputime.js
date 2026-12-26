/* render/gputime.js — скільки мілісекунд відеокарта витратила на кадр (і на кожну його частину, коли parts = true). Відповідь приходить із запізненням на кілька кадрів, кадр не чекає. */
export class GpuTime {
  constructor(renderer, parts = false) { this.gl = renderer.getContext(); this.x = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.parts = parts; this.live = []; this.pool = []; this.cur = null; this.sum = {}; this.last = []; this.fr = 0; }
  get ok() { return !!this.x; }
  begin(name) { if (!this.x) return; const gl = this.gl; if (this.cur) this.end(); if (this.live.length > 90) return; const q = this.pool.pop() || gl.createQuery(); gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.cur = { q, name, f: this.fr }; }
  mark(name) { if (this.parts) this.begin(name); }
  end() { if (!this.cur) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.live.push(this.cur); this.cur = null; }
  // зібрати готові заміри; повертає час останнього завершеного кадру або 0
  poll() { if (!this.x) return 0; this.end(); this.fr++; const gl = this.gl; let r = 0; if (gl.getParameter(this.x.GPU_DISJOINT_EXT)) { for (const c of this.live) this.pool.push(c.q); this.live.length = 0; return 0; }
    while (this.live.length && gl.getQueryParameter(this.live[0].q, gl.QUERY_RESULT_AVAILABLE)) { const c = this.live.shift(), ms = gl.getQueryParameter(c.q, gl.QUERY_RESULT) / 1e6; this.pool.push(c.q); const s = this.sum[c.name] || (this.sum[c.name] = []); s.push(ms); if (s.length > 40) s.shift(); if (this.parts) this.acc = (this.acc || 0) + ms; else r = ms; } if (this.parts && !this.live.length) { r = this.acc || 0; this.acc = 0; } return r; }
  median(name) { const s = (this.sum[name] || []).slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; }
  report() { const o = {}; let t = 0; for (const k in this.sum) { o[k] = +this.median(k).toFixed(2); t += o[k]; } o['разом'] = +t.toFixed(2); return o; }
  clear() { this.sum = {}; }
}
