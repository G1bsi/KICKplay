/* dnd2/stage.js — двір «Нищего кейса»: тло — знімок із Blender (dnd2_world.py) із живими шарами світла, поверх — справжні 3D-чемодани,
   золотий телефон, вогонь, гірлянда, привиди сум. Камера стоїть на місці: наближення — це збільшення кадру, тож тло й 3D сходяться піксель у піксель.
   «Одиниці» — пікселі екрана 1920×1080, на які розрахована сцена. Правил гри тут немає (dnd2.js). */
const T = window.THREE, F = 2038, CAM = [0, 2.35, 8.6], PITCH = 5.45 * Math.PI / 180, CO = Math.cos(PITCH), SI = Math.sin(PITCH);
export const IW = 2112, IH = 1330, W = .95, H = .66;
export const SLOTS = []; for (const [y, z] of [[0, 1.95], [-.45, .97]]) for (let i = 0; i < 5; i++) SLOTS.push([(i - 2) * 1.06, z, -y]);
export const MINE = [-1.60, .60, 2.35 + .232], PHONE = [1.43, .618, 2.25], FIRE = [2.42, .90, 1.75], LAMP = [1.90, .87, 2.03];
export const TINT = [[1.05, .62, .36], [.58, .66, .50], [.86, .34, .27], [.66, .66, .70], [1.08, .84, .44], [.42, .58, .74], [.95, .55, .30], [.62, .27, .24], [.72, .74, .50], [1.0, .74, .52]];
/* сума лежить у відкритому кейсі: картонка, як у номерів. Велика сума вийшла з гри — червоний напис, мала — зелений */
export function sumCard(c, text, bad) { const x = c.getContext('2d', CPU), w = c.width, h = c.height; x.clearRect(0, 0, w, h); carton(x, 8, 8, w - 16, h - 16, 77, '#f1e2bf'); marker(x, text, w / 2, h / 2 + 4, h * .42, bad ? '#96170d' : '#17602c', w * .87); }
export const ROT = [-3, 2, -1.5, 3.5, -2, 2.5, -3.5, 1.5, -2.5, 3];
export const unit = (x, y, z) => { const dx = x - CAM[0], dy = y - CAM[1], dz = z - CAM[2], cy = dy * CO - dz * SI, cz = -dz * CO - dy * SI; return [960 + F * dx / cz, 540 - F * cy / cz, F / cz]; };
const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, backOut = k => 1 + 2.5 * Math.pow(k - 1, 3) + 1.5 * Math.pow(k - 1, 2);
const FONT = '"Unbounded", "Manrope", system-ui, sans-serif';

const OUT = `vec3 tone(vec3 h){vec3 y=1.-exp(-max(h,0.));return mix(y*12.92,1.055*pow(max(y,1e-5),vec3(1./2.4))-.055,step(.0031308,y));}`;
const BACK_F = `precision highp float;varying vec2 vU;uniform sampler2D map,lay,ink;uniform vec4 sheet;uniform float dim,red,spot,fire,mineOn,inkOn;uniform vec3 fl;uniform float gone[10];uniform vec4 rc[11];${OUT}
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
float L(vec2 q,float x,float y){q=clamp(q,.004,.996);return texture2D(lay,vec2((q.x+x)*.5,1.-(1.-q.y+y)/3.)).r;}
float inr(vec2 u,vec4 r){vec2 a=smoothstep(r.xy-14.,r.xy+14.,u)*(1.-smoothstep(r.zw-14.,r.zw+14.,u));return a.x*a.y;}
void main(){vec2 q=vec2((vU.x-960.)/${IW}.+.5,.5-(vU.y-540.)/${IH}.);vec3 h=-log(1.-min(lin(texture2D(map,clamp(q,.001,.999)).rgb),.9965));
float k=0.;for(int i=0;i<10;i++)k+=gone[i]*inr(vU,rc[i]);k+=mineOn*inr(vU,rc[10]);if(k>.003){float r=L(q,0.,2.);h*=exp2((r*6.-3.)*min(k,1.));}
vec3 ch=h/(dot(h,vec3(.3,.5,.2))+.02);ch=mix(vec3(1.),min(ch,2.),.45);
float g=L(q,0.,0.),f=L(q,1.,0.),rd=L(q,0.,1.),sp=L(q,1.,1.);g*=g*8.;f*=f*8.;rd*=rd*8.;sp*=sp*8.;
h=h*dim+ch*(fl*g+vec3(1.,.42,.11)*f*fire+vec3(1.,.05,.03)*rd*red+vec3(1.,.82,.55)*sp*spot);
vec2 s=(vU-sheet.xy)/(sheet.zw-sheet.xy);if(s.x>0.&&s.x<1.&&s.y>0.&&s.y<1.){vec4 t=texture2D(ink,vec2(s.x,1.-s.y));vec3 k=lin(t.rgb);h=mix(h,h*mix(k*.55,vec3(1.),smoothstep(.55,1.,min(k.g,k.b))),t.a*inkOn);}
vec2 e=smoothstep(vec2(0.),vec2(.075,.10),q)*smoothstep(vec2(0.),vec2(.075,.10),1.-q);h=mix(vec3(.010,.0075,.007),h,e.x*e.y);gl_FragColor=vec4(tone(h),1.);}`;
const CASE_V = `attribute vec3 position,normal;attribute vec2 uv;attribute vec4 color;uniform mat4 modelMatrix,viewMatrix,projectionMatrix;varying vec2 vT;varying vec3 vN,vP;varying vec4 vC;
#ifdef LABEL
attribute vec2 uv2;varying vec2 vL;
#endif
void main(){vT=uv;vC=color;vec4 p=modelMatrix*vec4(position,1.);vP=p.xyz;vN=mat3(modelMatrix)*normal;
#ifdef LABEL
vL=uv2;
#endif
gl_Position=projectionMatrix*viewMatrix*p;}`;
const CASE_F = `precision highp float;varying vec2 vT;varying vec3 vN,vP;varying vec4 vC;uniform sampler2D map,lm,env;uniform vec3 tint,fl,glow;uniform float a0,a1,mixA,open,dim,red,boost;${OUT}
#ifdef LABEL
varying vec2 vL;
#endif
vec3 E(float t,vec2 q){vec2 c=vec2(mod(t,4.),floor(t/4.));vec3 e=texture2D(lm,vec2((clamp(q,.006,.994).x+c.x)*.25,1.-(1.-clamp(q,.006,.994).y+c.y)/3.)).rgb;return e*e*4.;}
vec3 sky(vec3 r){vec3 c=texture2D(env,vec2(atan(r.x,-r.z)*.15915+.5,asin(clamp(r.y,-1.,1.))*.31831+.5)).rgb;return c*c*c*7.;}
void main(){vec3 n=normalize(vN),v=normalize(vec3(${CAM.join(',')})-vP);if(!gl_FrontFacing)n=-n;vec4 t=texture2D(map,vT);vec3 al=pow(t.rgb,vec3(2.2));
#ifdef LABEL
if(t.a<.35)discard;vec2 lq=vL;
#else
vec2 lq=vT;al=mix(al,mix(vec3(dot(al,vec3(.3,.55,.15))),al,.8)*tint*1.42,vC.g);
#endif
vec3 e=mix(E(a0,lq),E(a1,lq),mixA);
#ifndef LABEL
float inn=step(.814,vT.y)*step(vT.y,.88)+step(vT.x,.5)*step(.35,vT.y)*step(vT.y,.70)+step(.5,vT.x)*step(vT.y,.349);e*=mix(1.,smoothstep(.0,.55,open),min(inn,1.));
#endif
float up=.5+.5*n.y,fr=max(n.z,0.);vec3 h=al*(e*dim*(1.+boost)+fl*(.35*fr+.25*up)+vec3(1.,.06,.04)*red*max(dot(n,normalize(vec3(${LAMP.join(',')})-vP)),0.)*.5)+al*glow;
vec3 r=reflect(-v,n);float fz=pow(1.-max(dot(n,v),0.),4.);h+=vC.r*sky(r)*al*1.5*dim*(.35+e)+(1.-vC.r)*sky(r)*(.012+.10*fz)*dim;gl_FragColor=vec4(tone(h),1.);}`;
const GOLD_F = `precision highp float;varying vec2 vT;varying vec3 vN,vP;varying vec4 vC;uniform sampler2D env;uniform vec3 fl;uniform float dim,red,open;${OUT}
vec3 sky(vec3 r){vec3 c=texture2D(env,vec2(atan(r.x,-r.z)*.15915+.5,asin(clamp(r.y,-1.,1.))*.31831+.5)).rgb;c=c*c*c*7.;
vec3 k=normalize(vec3(-.62,.62,.48)),k2=normalize(vec3(.62,.30,.72)),k3=normalize(vec3(.05,.80,.60));c=c*1.25+vec3(1.,.80,.55)*(smoothstep(.90,.96,dot(r,k))*2.6+smoothstep(.30,1.,dot(r,k))*.42)*dim;c+=vec3(1.,.72,.42)*(smoothstep(.86,.92,dot(r,k2))*.8+smoothstep(.93,.97,dot(r,k3))*1.5)*dim;c+=vec3(1.,.05,.03)*red*smoothstep(.55,1.,dot(r,normalize(vec3(.55,.25,-.2))))*3.;return c;}
void main(){vec3 n=normalize(vN),v=normalize(vec3(${CAM.join(',')})-vP);if(!gl_FrontFacing)n=-n;vec3 r=reflect(-v,n);float nv=max(dot(n,v),0.),fz=pow(1.-nv,5.);
vec3 g=vec3(1.,.56,.13);vec3 h=mix(vec3(0.),(sky(r)+vec3(.12,.10,.08))*mix(g,vec3(1.,.8,.5),fz*.6),vC.r);
vec3 d=vC.b>.7?vec3(.012,.008,.007):vec3(.62,.52,.34)*(.30*dim+.35*max(dot(n,normalize(vec3(-.6,.7,.5))),0.));h+=(1.-vC.r)*(d+sky(r)*(.03+.5*fz))+vC.r*g*fl*.12;float low=smoothstep(.0,.06,vP.y-.618);h*=mix(.55,1.,low);gl_FragColor=vec4(tone(h),1.);}`;
const SPR_V = `attribute vec3 position;attribute vec2 uv;uniform mat4 modelMatrix,viewMatrix,projectionMatrix;varying vec2 vT;void main(){vT=uv;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`;
const FIRE_F = `precision highp float;varying vec2 vT;uniform float t,amp;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){return n(p)*.55+n(p*2.1+7.)*.3+n(p*4.3+3.)*.15;}void main(){vec2 p=vT*2.-1.;float y=vT.y;p.x+=(fb(vec2(p.x*1.6,y*2.2-t*1.9))-.5)*1.0*y;float w=mix(.62,.05,pow(y,.8));float d=1.-smoothstep(w*.25,w,abs(p.x));float f=fb(vec2(p.x*3.,y*3.-t*2.8));
float a=d*smoothstep(0.,.10,y)*smoothstep(1.,.25,y+f*.55-.18);a=clamp(a*1.7-.25,0.,1.);vec3 c=mix(vec3(1.,.16,.02),vec3(1.,.62,.13),smoothstep(.15,.65,a));c=mix(c,vec3(1.,.93,.62),smoothstep(.62,1.,a)*(1.-y));gl_FragColor=vec4(c*a*amp,a*.55);}`;
const DOT_V = `attribute vec3 position;attribute vec4 q;attribute vec3 col;uniform mat4 viewMatrix,projectionMatrix;uniform float px;varying vec4 vC;void main(){vC=vec4(col,q.y);vec4 p=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=min(q.x*px/-p.z,512.);}`;
const DOT_F = `precision highp float;varying vec4 vC;uniform float core;void main(){float d=length(gl_PointCoord*2.-1.);if(d>1.)discard;float a=pow(1.-d,2.2)+core*smoothstep(.24,.10,d)*2.2;gl_FragColor=vec4(vC.rgb*a*vC.a,0.);}`;
const BIT_V = `attribute vec3 position;attribute vec4 q;attribute vec3 col,at;attribute vec3 rt;uniform mat4 viewMatrix,projectionMatrix;varying vec3 vC;void main(){vec3 p=position*q.x;float a=rt.x,b=rt.y;p.yz=mat2(cos(a),sin(a),-sin(a),cos(a))*p.yz;p.xz=mat2(cos(b),sin(b),-sin(b),cos(b))*p.xz;float l=.55+.45*abs(cos(a)*cos(b));vC=col*l;gl_Position=projectionMatrix*viewMatrix*vec4(p+at,1.);}`;
const BIT_F = `precision mediump float;varying vec3 vC;void main(){gl_FragColor=vec4(vC,1.);}`;

const CPU = { willReadFrequently: true };   // написи малюються процесором: заливка з такого полотна не змушує кадр чекати на відеокарту
const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d', CPU), w, h); return c; };
const prng = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/* картонка з рваним краєм, на двох шматках скотчу */
export function carton(x, X, Y, w, h, seed, tone) {
  const r = prng(seed), P = [], st = 13; for (let i = 0; i <= w; i += st) P.push([X + i, Y + r() * 4]); for (let i = 0; i <= h; i += st) P.push([X + w - r() * 4, Y + i]); for (let i = w; i >= 0; i -= st) P.push([X + i, Y + h - r() * 4]); for (let i = h; i >= 0; i -= st) P.push([X + r() * 4, Y + i]);
  x.save(); x.beginPath(); P.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.fillStyle = tone || '#e4c594'; x.fill(); x.save(); x.clip();
  for (let i = 0; i < w; i += 7) { x.fillStyle = 'rgba(120,80,35,' + (.03 + r() * .05) + ')'; x.fillRect(X + i, Y, 2, h); }
  for (let i = 0; i < 260; i++) { x.fillStyle = r() < .5 ? 'rgba(90,55,20,.13)' : 'rgba(255,240,205,.20)'; x.fillRect(X + r() * w, Y + r() * h, 1 + r() * 7, 1); }
  const g = x.createLinearGradient(0, Y, 0, Y + h); g.addColorStop(0, 'rgba(255,245,220,.18)'); g.addColorStop(1, 'rgba(90,50,10,.20)'); x.fillStyle = g; x.fillRect(X, Y, w, h); x.restore(); x.lineWidth = 2; x.strokeStyle = 'rgba(95,60,25,.55)'; x.stroke(); x.restore();
}
/* напис маркером: трохи «живий» контур */
export function marker(x, s, cx, cy, fs, col, wide) {
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 ' + fs + 'px ' + FONT; while (wide && x.measureText(s).width > wide && fs > 18) { fs -= 4; x.font = '800 ' + fs + 'px ' + FONT; }
  const m = x.measureText(s), dy = ((m.actualBoundingBoxAscent || 0) - (m.actualBoundingBoxDescent || 0)) / 2; x.fillStyle = col; x.fillText(s, cx, cy + dy); x.lineWidth = fs * .03; x.strokeStyle = col; x.lineJoin = 'round'; x.strokeText(s, cx + fs * .008, cy + dy + fs * .006);
}

/* де стоїть кадр у вікні: широке — сцена на весь екран між цінниками; вузьке — сцена вгорі, під нею місце для цінників і кнопок */
export function place(host) {
  const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight, low = w < 900 || w / h < 1.05; let s, cy = 540, bottom = h;
  if (low) { const top = w < 700 ? 112 : 96, need = w < 700 ? h < 760 ? 362 : 330 : 436; s = Math.max(.2, Math.min(w / 1372, (h - top - need) / 1060)); cy = 14 - (top - h / 2) / s; bottom = Math.round(top + 1058 * s); }
  else { const bw = Math.max(150, Math.min(262, w * .137)); s = Math.min(w / 1920, (w - 2 * bw - w * .034) / 1312, h / 1000); }
  return { w, h, s, low, cy, bottom };
}

export async function create(host, get, V) {
  const r = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }), cv = r.domElement; if (!r.getContext()) throw new Error('нет WebGL');
  r.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); r.autoClear = false; r.sortObjects = false; r.setClearColor(0x0a0706, 1); cv.className = 'd2-canvas';
  const pic = async (n, mip) => { const b = await createImageBitmap(await (await get(n)).blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new T.Texture(b); t.flipY = false; t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.anisotropy = mip ? 4 : 1; t.needsUpdate = true; return t; };
  const [back, lay, col, lm, env, kit] = await Promise.all([pic('back.webp', 1), pic('lay.webp'), pic('case.webp', 1), pic('lm.webp'), pic('env.webp'), get('kit.bin').then(q => q.arrayBuffer()), document.fonts && document.fonts.load ? Promise.race([document.fonts.load('800 40px "Unbounded"', '0123456789 ₽ ВЫБЕРИ'), new Promise(q => setTimeout(q, 1500))]).catch(() => {}) : 0]);
  env.wrapS = T.RepeatWrapping;
  // ── сітки з kit.bin ──
  const dv = new DataView(kit), hl = dv.getUint32(0, true), HD = JSON.parse(new TextDecoder().decode(new Uint8Array(kit, 4, hl))), G = {};
  for (const k in HD) { const m = HD[k], at = 4 + hl + m.at, n = m.v, P = new Float32Array(n * 3), u16 = new Uint16Array(kit.slice(at, at + n * 20)), i8 = new Int8Array(kit, at, n * 20), u8 = new Uint8Array(kit, at, n * 20), N = new Int8Array(n * 4), U = new Uint16Array(n * 2), C = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { P[i * 3 + c] = m.mn[c] + u16[i * 10 + c] / 65535 * (m.mx[c] - m.mn[c]); N[i * 4 + c] = i8[i * 20 + 8 + c]; C[i * 4 + c] = u8[i * 20 + 16 + c]; } U[i * 2] = u16[i * 10 + 6]; U[i * 2 + 1] = u16[i * 10 + 7]; }
    const g = G[k] = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 4, true)); g.setAttribute('uv', new T.BufferAttribute(U, 2, true)); g.setAttribute('color', new T.BufferAttribute(C, 4, true)); g.setIndex(new T.BufferAttribute(new Uint16Array(kit.slice(at + n * 20, at + n * 20 + m.i * 2)), 1)); }
  const scene = new T.Scene(), cam = new T.Camera(); scene.matrixWorldAutoUpdate = true; cam.position.set(...CAM); cam.rotation.x = -PITCH; cam.updateMatrixWorld(true);
  const SH = { fl: { value: new T.Vector3() }, dim: { value: 1 }, red: { value: 0 }, env: { value: env }, lm: { value: lm } };
  const raw = (vs, fs, u, o) => { const m = new T.RawShaderMaterial(Object.assign({ vertexShader: vs, fragmentShader: fs, uniforms: u }, o)); m.toneMapped = false; return m; };
  const add = (g, m, ord, par) => { const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = ord || 0; (par || scene).add(o); return o; };
  const canTex = (c, mip) => { const t = new T.CanvasTexture(c); t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.anisotropy = 4; return t; };
  // ── тло ──
  const ink = document.createElement('canvas'); ink.width = 1536; ink.height = 384; const inkT = canTex(ink);
  const su = [unit(-1.66, 3.70, -.50), unit(1.66, 2.93, -.50)];
  const bu = { map: { value: back }, lay: { value: lay }, ink: { value: inkT }, sheet: { value: new T.Vector4(su[0][0], su[0][1], su[1][0], su[1][1]) }, dim: SH.dim, red: SH.red, spot: { value: 0 }, fire: { value: 0 }, mineOn: { value: 0 }, inkOn: { value: 1 }, fl: SH.fl, gone: { value: new Float32Array(10) }, rc: { value: [] } };
  for (let i = 0; i < 11; i++) { const p = i < 10 ? SLOTS[i] : MINE, a = unit(p[0] - W / 2, p[1] + H, p[2] - .16), b = unit(p[0] + W / 2, p[1], p[2] + .1), m = i < 10 ? [12, 34, 12, 26] : [46, 40, 90, 150]; bu.rc.value.push(new T.Vector4(a[0] - m[0], a[1] - m[1], b[0] + m[2], b[1] + m[3])); }
  const vw = { value: new T.Vector4() }, tri = new T.BufferGeometry(); tri.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); bu.vw = vw;
  add(tri, raw('attribute vec3 position;uniform vec4 vw;varying vec2 vU;void main(){vU=vec2(vw.x+position.x*vw.z,vw.y-position.y*vw.w);gl_Position=vec4(position.xy,.9999,1.);}', BACK_F, bu, { depthTest: false, depthWrite: false }), -10);
  // ── таблички з номерами ──
  const LW = 320, LH = 232, lab = canvas(LW * 5, LH * 2, x => { for (let i = 0; i < 10; i++) { const X = (i % 5) * LW, Y = (i / 5 | 0) * LH; x.save(); x.translate(X, Y); carton(x, 14, 16, LW - 28, LH - 30, 31 + i * 7, '#f6dfb4'); marker(x, String(i + 1), LW / 2, LH / 2 + 4, 158, '#20130a'); 
    for (const s of [-1, 1]) { x.save(); x.translate(LW / 2 + s * 112, 20); x.rotate(s * .5); x.fillStyle = 'rgba(176,176,170,.92)'; x.fillRect(-34, -13, 68, 26); x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(-34, -13, 68, 7); x.restore(); } x.restore(); } }), labT = canTex(lab, 1); labT.premultiplyAlpha = false;
  const labG = i => { const w = .56, h = w * LH / LW, a = ROT[i] * Math.PI / 180, g = new T.BufferGeometry(), P = [], U = [], U2 = [], cx = 0, cy = .325, X = (i % 5) / 5, Y = 1 - ((i / 5 | 0) + 1) / 2; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const x = (u - .5) * w, y = (v - .5) * h, px = cx + x * Math.cos(a) - y * Math.sin(a), py = cy + x * Math.sin(a) + y * Math.cos(a); P.push(px, py, .1145); U.push(X + u / 5, Y + v / 2); U2.push(.003 + (px + W / 2) / W * .494, .003 + py / H * .344); }
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(U), 2)); g.setAttribute('uv2', new T.BufferAttribute(new Float32Array(U2), 2)); g.setAttribute('color', new T.BufferAttribute(new Uint8Array(16), 4, true)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
  const quad = new T.PlaneGeometry(1, 1), cases = [], DBL = { side: T.DoubleSide };
  const blend = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation }, glowB = Object.assign({}, blend, { blendDst: T.OneFactor });
  
  for (let i = 0; i < 10; i++) {
    const u = { map: { value: col }, lm: SH.lm, env: SH.env, fl: SH.fl, red: SH.red, dim: { value: 1 }, tint: { value: new T.Vector3(...TINT[i]) }, glow: { value: new T.Vector3() }, a0: { value: i }, a1: { value: 10 }, mixA: { value: 0 }, open: { value: 0 }, boost: { value: 0 } };
    const o = new T.Group(), lid = new T.Group(), m = raw(CASE_V, CASE_F, u, DBL); scene.add(o); o.add(lid); add(G.body, m, 1, o); add(G.lid, m, 1, lid);
    const lu = Object.assign({}, u, { map: { value: labT } }); add(labG(i), raw(CASE_V, CASE_F, lu, { defines: { LABEL: 1 } }), 2, lid);
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 304; const st = canTex(sc, 1); st.premultiplyAlpha = false; const pu = { map: { value: st }, mul: { value: new T.Vector3(1, 1, 1) } }, p = add(quad, raw(SPR_V, 'precision highp float;varying vec2 vT;uniform sampler2D map;uniform vec3 mul;void main(){vec4 c=texture2D(map,vT);gl_FragColor=vec4(c.rgb*c.a*mul,c.a);}', pu, blend), 3, o); p.position.set(0, .325, -.112); p.scale.set(.80, .475, 1); p.visible = false;
    cases.push({ o, lid, u, sum: p, sc, st, pu, tint: TINT[i], open: 0, dimT: 1, plate: null, at: null });
  }
  // ── телефон ──
  const ph = new T.Group(), hand = new T.Group(), gm = raw(CASE_V, GOLD_F, { env: SH.env, fl: SH.fl, dim: SH.dim, red: SH.red, open: { value: 0 } }, DBL); ph.position.set(...PHONE); ph.rotation.y = -.12; scene.add(ph); ph.add(hand); add(G.phone, gm, 1, ph); add(G.handset, gm, 1, hand);
  // ── вогонь ──
  const fu = { t: { value: 0 }, amp: { value: 1 } }, fireM = add(quad, raw(SPR_V, FIRE_F, fu, blend), 4); fireM.position.set(FIRE[0], FIRE[1] + .30, FIRE[2]); fireM.scale.set(.62, .84, 1);
  // ── вогники: лампочки гірлянди, лампа банкіра, жарини, димок ──
  const pts = (n, core, mat) => { const g = new T.BufferGeometry(), a = { p: new Float32Array(n * 3), q: new Float32Array(n * 4), c: new Float32Array(n * 3) }; g.setAttribute('position', new T.BufferAttribute(a.p, 3)); g.setAttribute('q', new T.BufferAttribute(a.q, 4)); g.setAttribute('col', new T.BufferAttribute(a.c, 3)); const m = raw(DOT_V, DOT_F, { px: PX, core: { value: core } }, glowB), o = new T.Points(g, m); o.frustumCulled = false; o.renderOrder = 6; scene.add(o); return { g, o, a, n, up() { for (const k of ['position', 'q', 'col']) g.attributes[k].needsUpdate = true; } }; };
  const PX = { value: 1 }, B = [], sw = (x0, z0, x1, z1, dip, k, y, dead, s) => { for (let i = 0; i < k; i++) { if (i === dead) continue; const t = (i + .5) / k; B.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t - dip * 4 * t * (1 - t) - .062, -y, s]); } };
  sw(-3.05, 4.05, -1.76, 3.80, .22, 4, .5, -1, 1); sw(1.76, 3.80, 3.12, 4.02, .22, 4, .5, 2, 1); for (let i = 0; i < 4; i++) sw(-2.78 + i * 1.39, 1.9, -2.78 + (i + 1) * 1.39, 1.905, .05, 4, -.045, i === 1 ? 2 : -1, .8); sw(-2.8, 2.86, 0, 2.8, .035, 9, .4, 6, .75); sw(0, 2.8, 2.8, 2.86, .035, 9, .4, -1, .75);
  const bulbs = pts(B.length + 1, .55), soft = pts(150, 0); B.forEach((b, i) => bulbs.a.p.set(b.slice(0, 3), i * 3)); bulbs.a.p.set(LAMP, B.length * 3); soft.g.setDrawRange(0, 0);
  // ── папірці ──
  const BN = 170, bits = new T.InstancedBufferGeometry(); bits.setAttribute('position', new T.BufferAttribute(new Float32Array([-.5, -.75, 0, .5, -.75, 0, .5, .75, 0, -.5, .75, 0]), 3)); bits.setIndex([0, 1, 2, 0, 2, 3]); const bA = {}; for (const [k, s] of [['at', 3], ['q', 4], ['col', 3], ['rt', 3]]) { const a = new T.InstancedBufferAttribute(new Float32Array(BN * s), s); bits.setAttribute(k, a); bA[k] = a; } bits.instanceCount = 0; add(bits, raw(BIT_V, BIT_F, {}, DBL), 5); const conf = [];
  const plC = document.createElement('canvas'); plC.width = 768; plC.height = 432; const plT = canTex(plC, 1); plT.premultiplyAlpha = false; const plU = { map: { value: plT }, op: { value: 1 }, mul: { value: new T.Vector3(1, 1, 1) }, cut: { value: new T.Vector4(0, 0, 1, 1) } }, plO = add(quad, raw(SPR_V, 'precision highp float;varying vec2 vT;uniform sampler2D map;uniform float op;void main(){vec4 c=texture2D(map,vT);gl_FragColor=vec4(c.rgb*c.a,c.a)*op;}', plU, blend), 3, cases[0].o); plO.scale.set(.80, .45, 1); plO.position.set(0, .325, -.112); plO.visible = false;

  const S = { w: 0, h: 0, s: 1, low: false, home: { x: 960, y: 540 }, v: { x: 960, y: 540, k: 1 }, vt: null, tw: [], busy: 0, on: false, raf: 0, last: 0, draw: 0, ring: 0, flash: null, dimT: 1, spotT: 0, hov: 0, can: () => false, moved: 0, lost: false, fps: null, mine: 0 };
  const now = () => performance.now(), wake = () => { S.moved = now(); };
  function layout() {
    const L = place(host), { w, h, s, low, cy } = L; S.bottom = L.bottom;
    S.w = w; S.h = h; S.s = s; S.low = low; S.home = { x: 960, y: cy }; if (!S.vt && !S.focus) Object.assign(S.v, S.home, { k: 1 });
    const pr = r.getPixelRatio(); if (cv.width !== Math.round(w * pr) || cv.height !== Math.round(h * pr)) { r.setSize(w, h, false); cv.style.width = w + 'px'; cv.style.height = h + 'px'; } wake(); return S;
  }
  const clampV = (x, y, k) => { const hx = S.w / 2 / (S.s * k), hy = S.h / 2 / (S.s * k); return { x: hx > IW / 2 - 60 ? 960 : Math.min(960 + IW / 2 - 60 - hx, Math.max(960 - IW / 2 + 60 + hx, x)), y: hy > IH / 2 - 60 ? S.home.y : Math.min(540 + IH / 2 - 50 - hy, Math.max(540 - IH / 2 + 50 + hy, y)), k }; };
  function camera() {
    const v = S.v, hx = S.w / 2 / (S.s * v.k), hy = S.h / 2 / (S.s * v.k), n = .5; vw.value.set(v.x, v.y, hx, hy); PX.value = F * S.s * v.k * r.getPixelRatio();
    cam.projectionMatrix.makePerspective((v.x - hx - 960) / F * n, (v.x + hx - 960) / F * n, -(v.y - hy - 540) / F * n, -(v.y + hy - 540) / F * n, n, 24);
  }
  const tween = (dur, fn) => new Promise(res => { S.tw.push({ t0: now(), dur, fn, res }); wake(); });
  const zoomTo = (x, y, k, dur) => { const a = Object.assign({}, S.v), b = clampV(x, y, k); S.focus = k > 1.001; const vt = S.vt = {}; return tween(dur, q => { if (S.vt !== vt) return; const e = ease(q); S.v.k = Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * e); const m = Math.abs(b.k - a.k) < .01 ? e : (1 / a.k - 1 / S.v.k) / (1 / a.k - 1 / b.k); S.v.x = a.x + (b.x - a.x) * m; S.v.y = a.y + (b.y - a.y) * m; if (q >= 1) { Object.assign(S.v, b); S.vt = null; } }); };
  const midOf = p => { const u = unit(p[0], p[1] + H * .5, p[2]); return u; };
  const put = (c, p) => { c.at = p; c.o.position.set(...p); c.o.rotation.set(0, 0, 0); c.o.scale.setScalar(1); };
  // верхня полиця: кришка лягає майже рівно, щоб не накривати кейс під нею
  const setOpen = (c, k) => { c.open = k; c.lid.rotation.x = k * (c.home < 5 ? 94 : 115) * Math.PI / 180; c.u.open.value = Math.min(1, Math.max(0, k)); };

  // ── частинки ──
  const softs = [], COLS = { g: [.25, 1, .45], r: [1, .22, .20], y: [1, .72, .25], w: [.8, .72, .6] };
  const wisp = (x, y, z, c, size, life, vy, al) => { if (softs.length < 150) softs.push({ x, y, z, c, size, life, max: life, vx: (Math.random() - .5) * .3, vy: vy == null ? .4 : vy, al: al || .16 }); };
  function burst(p, cols, n, pow) { for (let i = 0; i < n && conf.length < BN; i++) { const c = new T.Color(cols[i % cols.length]); conf.push({ p: [p[0] + (Math.random() - .5) * .5, p[1] + .3 + Math.random() * .2, p[2] + .15], v: [(Math.random() - .5) * 3.2 * pow, (1.6 + Math.random() * 2.6) * pow, .2 + Math.random() * 1.6], r: Math.random() * 6, q: Math.random() * 6, dr: 4 + Math.random() * 7, c: [c.r, c.g, c.b], s: .035 + Math.random() * .035, life: 2.4 }); } wake(); }

  // ── кадр ──
  function frame(t) {
    S.raf = 0; if (!S.on || S.lost) return; S.raf = requestAnimationFrame(frame);
    const n = now(), idle = !S.tw.length && !conf.length && !S.flash && S.ring < n && n - S.moved > 500;
    if (idle && n - S.draw < 31) return;                 // спокій: лише вогонь і гірлянда — 30 кадрів на секунду досить
    step(n);
  }
  function step(n) {
    const dt = Math.min(.05, Math.max(.001, (n - S.last) / 1000)), sec = n / 1000, soft1 = k => 1 - Math.pow(1 - k, dt * 60); S.last = n; S.draw = n;
    for (let i = S.tw.length - 1; i >= 0; i--) { const q = S.tw[i], k = Math.min(1, (n - q.t0) / q.dur); q.fn(k); if (k >= 1) { S.tw.splice(i, 1); q.res(); } }
    const rg = S.ring > n, fk = .86 + .10 * Math.sin(sec * 9.1) * Math.sin(sec * 5.3) + .06 * Math.sin(sec * 23);
    SH.dim.value += (S.dimT * (rg ? .62 : 1) - SH.dim.value) * soft1(.09); SH.red.value += ((rg ? .55 + .45 * Math.sin(n / 55) : 0) - SH.red.value) * soft1(.35);
    bu.spot.value += (S.spotT - bu.spot.value) * soft1(.06); bu.fire.value = (fk - .86) * 1.6; fu.t.value = sec; fu.amp.value = .92 + (fk - .86);
    let fr = 0, fg = 0, fb = 0, fa = 0; if (S.flash) { const k = 1 - (n - S.flash.t) / S.flash.d; if (k <= 0) S.flash = null; else { fa = Math.min(1, k * 1.6) * (.72 + .28 * Math.sin(n / 60)); [fr, fg, fb] = S.flash.c; } } SH.fl.value.set(fr * fa, fg * fa, fb * fa);
    cases.forEach((c, i) => { const can = S.can(i + 1), t = S.hov === i + 1 ? .16 + .05 * Math.sin(sec * 8) : can ? .018 + .018 * Math.sin(sec * 2.2 + i * .7) : 0, g = c.u.glow.value; g.x += (t - g.x) * soft1(.25); g.y = g.x * .86; g.z = g.x * .55; c.u.dim.value += (c.dimT * SH.dim.value - c.u.dim.value) * soft1(.12); const e = (.25 + .72 * SH.dim.value) * Math.min(1, .35 + c.open * .8); c.pu.mul.value.set(e, e * .97, e * .92); });
    hand.position.y = 0; hand.rotation.z = 0; ph.rotation.z = 0; if (rg) { const k = Math.sin(n / 28); hand.position.y = Math.abs(k) * .045; hand.rotation.z = k * .055; ph.rotation.z = Math.sin(n / 21) * .012; }
    // лампочки
    const Q = bulbs.a.q, K = bulbs.a.c, base = (.80 - .35 * (1 - SH.dim.value)) * (1 - fa * .55); for (let i = 0; i < B.length; i++) { const tw = .90 + .10 * Math.sin(sec * 1.7 + i * 2.1), bad = i === 13 && Math.sin(sec * 11) * Math.sin(sec * 3.1) > .35 ? .25 : 1; Q[i * 4] = .38 * B[i][3]; Q[i * 4 + 1] = .42 * tw * bad; K[i * 3] = base + fr * fa * 1.1; K[i * 3 + 1] = base * .62 + fg * fa * 1.1; K[i * 3 + 2] = base * .27 + fb * fa * 1.1; }
    { const i = B.length; Q[i * 4] = 1.5; Q[i * 4 + 1] = .9; K[i * 3] = SH.red.value * 1.3; K[i * 3 + 1] = K[i * 3 + 2] = SH.red.value * .10; } bulbs.up();
    // жарини й димок
    if (Math.random() < dt * 5) wisp(FIRE[0] + (Math.random() - .5) * .3, FIRE[1] + .1, FIRE[2] + .05, [1, .5, .12], .022 + Math.random() * .02, 1.2 + Math.random(), .7 + Math.random() * .5, 1);
    for (let i = softs.length - 1; i >= 0; i--) { const p = softs[i]; p.life -= dt; if (p.life <= 0) { softs.splice(i, 1); continue; } p.x += (p.vx + .12 * Math.sin(sec * 3 + i)) * dt; p.y += p.vy * dt; }
    softs.forEach((p, i) => { const k = p.life / p.max; soft.a.p[i * 3] = p.x; soft.a.p[i * 3 + 1] = p.y; soft.a.p[i * 3 + 2] = p.z; soft.a.q[i * 4] = p.size * (p.al === 1 ? 2.4 : 2.6 - k); soft.a.q[i * 4 + 1] = p.al * k; soft.a.c.set(p.c, i * 3); }); soft.g.setDrawRange(0, softs.length); if (softs.length) soft.up();
    for (let i = conf.length - 1; i >= 0; i--) { const p = conf[i]; p.life -= dt; if (p.life <= 0 || p.p[1] < -.2) { conf.splice(i, 1); continue; } const dr = Math.pow(.32, dt); p.v[0] *= dr; p.v[2] *= dr; p.v[1] = Math.max(-1.7, p.v[1] - 5.2 * dt); for (let c = 0; c < 3; c++) p.p[c] += p.v[c] * dt; p.r += p.dr * dt; p.q += p.dr * .6 * dt; }
    if (conf.length || bits.instanceCount) { conf.forEach((p, i) => { bA.at.array.set(p.p, i * 3); bA.q.array[i * 4] = p.s; bA.col.array.set(p.c, i * 3); bA.rt.array[i * 3] = p.r; bA.rt.array[i * 3 + 1] = p.q; }); bits.instanceCount = conf.length; for (const k in bA) bA[k].needsUpdate = true; }
    camera(); r.render(scene, cam);
    // слабка відеокарта поруч із OBS: довгі кадри — менша роздільність
    const f = S.fps || (S.fps = { n: 0, t: 0 }), sp = window.KPSpeed && KPSpeed.speed || 1, d = (n - (f.l || n)) / sp; f.l = n; if (d > 0 && d < 250 && n - S.moved < 400) { f.n++; f.t += d; if (f.t > 2500) { if (f.t / f.n > 22 && r.getPixelRatio() > .75) { r.setPixelRatio(r.getPixelRatio() > 1 ? 1 : .75); layout(); } f.n = f.t = 0; } }
  }

  function screen(lines, accent) {   // напис на простирадлі; рядки [{t, c}]
    const x = ink.getContext('2d', CPU), w = ink.width, h = ink.height; x.globalCompositeOperation = 'source-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); if (!lines.length) { inkT.needsUpdate = true; wake(); return; }
    const L = lines.length === 3 ? [[lines[0]], [lines[1], lines[2]]] : lines.map(l => [l]), dark = '#1d1310', acc = accent || '#8f1d12', fs0 = L.length === 1 ? 190 : 150;
    L.forEach((row, i) => { const s = row.map(q => q.t).join(' '), y = L.length === 1 ? h / 2 : h * (i ? .735 : .285); x.textBaseline = 'middle'; x.textAlign = 'left'; let fs = fs0; x.font = '800 ' + fs + 'px ' + FONT; while (x.measureText(s).width > w - 330 && fs > 40) { fs -= 4; x.font = '800 ' + fs + 'px ' + FONT; } let X = (w - x.measureText(s).width) / 2; const m = x.measureText('Н'), dy = ((m.actualBoundingBoxAscent || 0) - (m.actualBoundingBoxDescent || 0)) / 2; row.forEach((q, j) => { x.fillStyle = q.small ? '#5b4636' : (i === 0 && L.length > 1 && !q.acc) ? dark : acc; x.fillText(q.t + (j < row.length - 1 ? ' ' : ''), X, y + dy); X += x.measureText(q.t + ' ').width; }); });
    inkT.needsUpdate = true; wake();
  }
  let ready = null;
  const st = {
    kind: '3d', S, cv, cases, unit, slotRect(n) { const c = cases[n - 1], p = c.o.position, a = unit(p.x - W / 2, p.y + H, p.z + .11), b = unit(p.x + W / 2, p.y, p.z + .11), f = (q) => [S.w / 2 + (q[0] - S.v.x) * S.s * S.v.k, S.h / 2 + (q[1] - S.v.y) * S.s * S.v.k], A = f(a), Z = f(b); return { l: A[0], t: A[1], r: Z[0], b: Z[1] }; },
    resize: layout,
    pick(x, y) { let best = 0, z = -9; for (let i = 1; i <= 10; i++) { const q = st.slotRect(i); if (x > q.l && x < q.r && y > q.t - 6 && y < q.b + 4 && cases[i - 1].o.position.z > z) { best = i; z = cases[i - 1].o.position.z; } } return best; },
    hover(n) { if (S.hov !== n) { S.hov = n; wake(); } }, can(f) { S.can = f; }, wake,
    reset() { for (const t of S.tw) { t.dead = 1; t.res(); } S.tw.length = 0; S.vt = null; S.focus = false; S.flash = null; S.ring = 0; S.dimT = 1; S.spotT = 0; conf.length = 0; softs.length = 0; plO.visible = false; cases.forEach((c, i) => { put(c, SLOTS[i]); setOpen(c, 0); c.dimT = 1; c.plate = null; c.u.dim.value = SH.dim.value; c.u.a0.value = i; c.u.a1.value = 10; c.u.mixA.value = 0; c.u.boost.value = 0; c.sum.visible = false; c.home = i; bu.gone.value[i] = 0; }); bu.mineOn.value = 0; S.mine = 0; Object.assign(S.v, S.home, { k: 1 }); wake(); },
    start() { S.on = true; layout(); S.last = now(); wake(); if (!S.raf) S.raf = requestAnimationFrame(frame); }, stop() { S.on = false; for (const t of S.tw) t.res(); S.tw.length = 0; conf.length = softs.length = 0; },
    screen, flash(c, d) { const q = new T.Color(c); S.flash = { c: [q.r * 1.5, q.g * 1.5, q.b * 1.5], t: now(), d }; wake(); }, ring(ms) { S.ring = now() + ms; wake(); }, dimAll(k) { S.dimT = k; wake(); },
    home: d => zoomTo(S.home.x, S.home.y, 1, d), lean(n, d) { const u = midOf(cases[n - 1].at); const k = 1.02; return zoomTo(S.home.x + (u[0] - 960) * .03, S.home.y + (u[1] - 540) * .05, k, d); },
    toPhone: d => { const u = unit(PHONE[0], PHONE[1] + .10, PHONE[2]); return zoomTo(u[0], u[1] - (S.low ? 0 : 10), S.low ? 1.7 : 2.0, d); }, toMine(d, wide) { const u = midOf(MINE); return zoomTo(u[0] + (wide ? 150 : 0), u[1] + (wide ? -90 : 34), wide ? 1.32 : S.low ? 1.9 : 1.95, d); }, toBoth(d) { return zoomTo(760, 620, 1.12, d); },
    // кейс летить дугою: slot → табурет (to = 0) чи на полицю (to = 1…10); світло на ньому перетікає від місця до місця
    fly(n, to, d, quiet) { const c = cases[n - 1], a = c.at, b = to ? SLOTS[to - 1] : MINE, i0 = c.home; if (i0 != null && i0 < 10) c.u.a0.value = i0; else c.u.a0.value = 10; c.u.a1.value = to ? to - 1 : 10; c.home = to ? to - 1 : 10; c.at = b; if (!to) S.spotT = 1; return tween(d, k => { const e = ease(k), s = Math.sin(Math.PI * e); c.o.position.set(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e + s * .62, a[2] + (b[2] - a[2]) * e + s * .75); c.o.rotation.set(s * -.12, Math.sin(Math.PI * 2 * e) * .30, s * .16 * (b[0] > a[0] ? -1 : 1)); c.u.mixA.value = e; if (!quiet) { bu.gone.value[i0] = Math.min(1, e * 2.2); bu.mineOn.value = Math.max(0, e * 3 - 2); } if (k >= 1) { put(c, b); S.mine = to ? S.mine : n; } }); },
    swap(a, b, d) { const h = b - 1; st.fly(a, b, d, 1); st.fly(b, 0, d, 1); S.mine = b; return tween(d, k => { const q = Math.sin(Math.PI * ease(k)); bu.gone.value[h] = Math.min(1, q * 1.6) * (k < 1); bu.mineOn.value = 1 - Math.min(1, q * 1.6) * (k < 1); }); },
    light(n, k) { cases[n - 1].u.boost.value = k; wake(); },
    shake(n, d) { const c = cases[n - 1], p = c.at; return tween(d, k => { const a = Math.sin(k * Math.PI * 7) * (1 - k); c.o.rotation.z = a * .045; c.o.position.y = p[1] + Math.abs(a) * .022; if (k >= 1) put(c, p); }); },
    open(n, d) { const c = cases[n - 1]; c.u.a0.value = c.home; c.u.mixA.value = 0; if (!c.plate) c.sum.visible = true; return tween(d, k => setOpen(c, backOut(k))); },
    spent(n) { cases[n - 1].dimT = .66; wake(); },
    plate(n, text) { const x = plC.getContext('2d', CPU); x.clearRect(0, 0, 768, 432); carton(x, 10, 10, 748, 412, 77, '#f1e2bf'); marker(x, text, 384, 222, 172, '#20130a', 660); plT.needsUpdate = true; const c = cases[n - 1]; c.o.add(plO); plO.visible = true; c.sum.visible = false; c.plate = 1; c.u.boost.value = .25; wake(); },
    prep(n, text, bad) { const c = cases[n - 1]; sumCard(c.sc, text, bad); c.st.needsUpdate = true; try { r.initTexture(c.st); } catch (e) { /* заллється в кадрі */ } },   // поки кейс ще закритий
    burst(n, cols, k, pow) { burst(n ? cases[n - 1].at : MINE, cols, k, pow || 1); },
    // шейдери складаються заздалегідь, картинки заливаються порціями, перший кадр — ще до показу
    warm() { return ready || (ready = (async () => { layout(); camera(); const vis = []; scene.traverse(o => { if (!o.visible) { vis.push(o); o.visible = true; } }); try { await r.compileAsync(scene, cam); } catch (e) { /* складуться в кадрі */ } const idle = () => new Promise(q => (window.requestIdleCallback ? requestIdleCallback(() => q(), { timeout: 60 }) : setTimeout(q, 0))); for (const t of [back, lay, col, lm, env, inkT, labT, plT, ...cases.map(c => c.st)]) { await idle(); try { r.initTexture(t); } catch (e) { /* — */ } } await idle(); bits.instanceCount = 1; soft.g.setDrawRange(0, 1); S.last = now(); step(now()); vis.forEach(o => { o.visible = false; }); bits.instanceCount = 0; })()); },
    snap() { step(now()); }, dispose() { S.on = false; cancelAnimationFrame(S.raf); S.raf = 0; try { r.dispose(); r.forceContextLoss(); } catch (e) { /* — */ } cv.remove(); },
  };
  cases.forEach((c, i) => { c.home = i; }); host.appendChild(cv); layout(); st.reset(); cases.forEach(c => { c.plate = null; }); return st;
}
