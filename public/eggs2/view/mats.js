// Egg Guys 2 — ролі матеріалів → кольори теми, візерунки формулами. [колір, колір візерунка, шорсткість, надувність]
export const ROLES = 'floorA floorB floorC trim rail post wall danger danger2 soft bouncy slick belt goal prop1 prop2 prop3 prop4 metal gold white glass light'.split(' ');
export const PTS = 'none dots stripes chevron checks waves tri hex zig star grid arrows'.split(' ');
export const THEMES = {
  park: { sky: ['#1E7FE8', '#8FD4FF', '#FFE9C9'], sun: ['#FFF0D2', 3.0], up: '#A9D4FF', gnd: '#F29AC0', fog: '#BFE4FF', fluid: ['#FF5FA2', '#FFA3C8'], dir: [.42, .80, .44], m: {
    floorA: ['#FFC93C', '#FFB01F', .5, .3], floorB: ['#37C8F0', '#1FAFE2', .5, .3], floorC: ['#A06BFF', '#8A50F2', .5, .3], trim: ['#FFF6E8', '#FF5FA2', .4, .6], rail: ['#FF4F8B', '#FFF1E2', .34, 1], post: ['#6B4DF0', '#FFF1E2', .4, .6], wall: ['#2FD0A8', '#1DB993', .45, .7],
    danger: ['#FF4438', '#FFF1E2', .32, 1], danger2: ['#FF8A1F', '#FFF1E2', .32, 1], soft: ['#22C3E8', '#FFF1E2', .3, 1], bouncy: ['#9BEA2E', '#5CC714', .35, 1], slick: ['#BFF1FF', '#8FE2FA', .12, .5], belt: ['#4A3FA8', '#FFD23C', .6, 0], goal: ['#FFF6E8', '#33203F', .5, .3],
    prop1: ['#FF6FA5', '#FFE1EC', .5, 1], prop2: ['#4FC3FF', '#DDF4FF', .5, 1], prop3: ['#FFD23C', '#FFF3C4', .5, 1], prop4: ['#7DDB5A', '#D8F7C6', .5, 1], metal: ['#C9D3E6', '#8794B0', .25, .2], gold: ['#FFC02E', '#FF9A1F', .22, .6], white: ['#FFF8EE', '#E9DFFF', .5, .6], glass: ['#CFF4FF', '#FFFFFF', .08, .5], light: ['#FFF3B0', '#FFFFFF', .5, 0] } }
};
export const lin = h => { const n = parseInt(h.replace('#', ''), 16); return [n >> 16, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); };
export const PATTERN = `
float aa(float d, float w){ return clamp(.5 - d / max(w, 1e-5), 0., 1.); }
float hx(vec2 p){ p = abs(p); return max(p.x * .8660254 + p.y * .5, p.y); }
float pattern(int k, vec2 u, float s, float pw){
  vec2 q = u / s; float w = pw * 1.2, m; if (w > 1.5) return .5; vec2 f;
  if (k == 1) { q *= 1.4; w *= 1.4; f = fract(vec2(q.x + .5 * floor(q.y), q.y)) - .5; m = aa(length(f) - .26, w); }
  else if (k == 2) { float a = q.x * .55 + q.y; m = aa(abs(fract(a) - .5) - .25, w); }
  else if (k == 3) { float a = q.y - abs(fract(q.x * .5) - .5) * 1.1; m = aa(abs(fract(a) - .5) - .22, w * 1.4); }
  else if (k == 4) { f = abs(fract(q * .5) - .5) - .25; m = aa(sign(f.x * f.y) * min(abs(f.x), abs(f.y)) * 2., w); }
  else if (k == 5) { float a = q.y + sin(q.x * 6.2832) * .16; m = aa(abs(fract(a) - .5) - .24, w * 1.3); }
  else if (k == 6) { vec2 t = vec2(q.x - q.y * .57735, q.y * 1.1547); f = fract(t); vec2 c = floor(t); float up = f.x + f.y < 1. ? 0. : 1.; float h = fract(sin(dot(c, vec2(12.99, 78.2)) + up * 4.1) * 437.5); m = h * .62; m = mix(m, .3, clamp(w * 1.2, 0., 1.)); }
  else if (k == 7) { vec2 r = vec2(1.1547 * .8660254, 1.), h = r * .5; vec2 a = mod(q, vec2(1.7320508, 1.)) - vec2(.8660254, .5), b = mod(q - vec2(.8660254, .5), vec2(1.7320508, 1.)) - vec2(.8660254, .5); f = dot(a, a) < dot(b, b) ? a : b; m = 1. - aa(hx(f.yx) - .44, w); }
  else if (k == 8) { float a = q.y + abs(fract(q.x) - .5) * .7; m = aa(abs(fract(a) - .5) - .24, w * 1.3); }
  else if (k == 9) { f = fract(vec2(q.x + .5 * floor(q.y), q.y)) - .5; float a = atan(f.x, f.y), r = length(f); a = abs(mod(a + .62832, 1.25664) - .62832); m = aa(r * cos(a) + r * sin(a) * .95 - .23, w); }
  else if (k == 10) { f = abs(fract(q) - .5); m = aa(.44 - max(f.x, f.y), w); }
  else if (k == 11) { float a = q.y - abs(q.x - floor(q.x) - .5) * .9; m = aa(abs(fract(a) - .5) - .16, w * 1.4) * aa(abs(fract(q.x) - .5) - .40, w); }
  else m = 0.; return m; }`;
