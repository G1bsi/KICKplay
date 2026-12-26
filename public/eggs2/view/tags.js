// Egg Guys 2 — ніки над головами: готові картинки, найближчі першими, без накладань. Одне й те саме в стрімера й на телефоні глядача.
const mix = (a, b, k) => a + (b - a) * k;
export function createTags(cv, touch) {
  const c2 = cv.getContext('2d'), T = new Map(); let W = 0, H = 0;
  function tag(e, hot) { const k = e.nick + (hot ? '*' : ''); let t = T.get(k); if (t) return t; const c = document.createElement('canvas'), g = c.getContext('2d'), F = '800 44px system-ui,sans-serif', s = e.nick.length > 22 ? e.nick.slice(0, 21) + '…' : e.nick; g.font = F; c.width = Math.ceil(g.measureText(s).width) + 28; c.height = 66; g.font = F; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 11; g.strokeStyle = '#33203F'; g.strokeText(s, 14, 34); g.fillStyle = hot ? '#FFD23C' : '#fff'; g.fillText(s, 14, 34); T.set(k, t = c); return t; }
  return {
    clear() { T.clear(); },
    // hot — чий нік жовтий і завжди видно (−1 — нічий); show — чий нік видно навіть після фінішу; skip — чий не малювати
    draw(L0, vp, a, { hot = -1, show = -1, skip = -1 } = {}) {
      const dp = Math.min(devicePixelRatio || 1, 2), w = innerWidth * dp | 0, h = innerHeight * dp | 0; if (w !== W || h !== H) { cv.width = W = w; cv.height = H = h; } c2.clearRect(0, 0, w, h); if (!L0.length || !L0[0].nick) return; const m = vp, L = [], box = [];
      L0.forEach((e, i) => { if (i === skip || e.st >= 9 && i !== show || e.st === 8) return; const x = mix(e.px, e.x, a), y = mix(e.py, e.y, a) + 1.85, z = mix(e.pz, e.z, a), q = m[3] * x + m[7] * y + m[11] * z + m[15]; if (q < 1) return; L.push([i === hot ? -1 : q, ((m[0] * x + m[4] * y + m[8] * z + m[12]) / q + 1) / 2 * w, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / q) / 2 * h, e, q, i]); }); L.sort((p, q) => p[0] - q[0]); let n = 0;
      for (const [, x, y, e, q, i] of L) { if (n >= 26 || q > 62) break; const o = i === hot, t = tag(e, o), px = Math.max(11, Math.min(touch ? o ? 17 : 13 : o ? 24 : 19, 230 / q)) * dp, s = px / 44, tw = t.width * s, th = t.height * s, bx = x - tw / 2, by = y - th; if (bx > w || bx + tw < 0 || by > h || by < 60 * dp || box.some(b => bx < b[2] && bx + tw > b[0] && by < b[3] && by + th > b[1])) continue; box.push([bx, by, bx + tw, by + th]); c2.drawImage(t, bx, by, tw, th); n++; }
    }
  };
}
