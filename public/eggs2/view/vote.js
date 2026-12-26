// Egg Guys 2 — голосування за наступну трасу: три картинки без назв. Той самий екран у стрімера й на телефоні глядача.
const CSS = `#vote{--u:min(1vw,1.78vh);position:fixed;inset:0;z-index:20;background:rgba(51,32,63,.72);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(2.2*var(--u));padding:calc(2*var(--u));font-family:Rubik,system-ui,sans-serif;color:#fff;text-align:center}
#vote h2{margin:0;font-weight:900;font-size:calc(5*var(--u));line-height:1}#vote p{margin:0;font-weight:700;font-size:calc(2*var(--u));line-height:1.2}
#vote .vs{display:flex;gap:calc(2.2*var(--u))}#vote .vc{position:relative;display:block;width:calc(28*var(--u));padding:calc(.8*var(--u));border:0;border-radius:calc(2*var(--u));background:#fff;color:#33203F;box-shadow:0 calc(.7*var(--u)) 0 #33203F;font:inherit;cursor:pointer;transition:transform .18s,opacity .25s}#vote .vc:active{transform:translateY(calc(.4*var(--u)))}
#vote img{display:block;width:100%;aspect-ratio:8/5;object-fit:cover;border-radius:calc(1.3*var(--u));background:#FFB3CE}#vote .vc b{position:absolute;left:calc(-.8*var(--u));top:calc(-1.2*var(--u));width:calc(5.6*var(--u));height:calc(5.6*var(--u));border-radius:50%;background:#FFD23C;display:grid;place-items:center;font-weight:900;font-size:calc(3.6*var(--u));line-height:1;box-shadow:0 0 0 calc(.6*var(--u)) #33203F}
#vote .vn{display:block;position:relative;margin-top:calc(.8*var(--u));height:calc(4*var(--u));border-radius:calc(1.1*var(--u));background:#EEE8F7;overflow:hidden}#vote .vn i{position:absolute;inset:0;background:#FFD23C;transform-origin:0 50%;transform:scaleX(0);transition:transform .3s}#vote .vn em{position:absolute;inset:0;display:grid;place-items:center;font-style:normal;font-weight:900;font-size:calc(2.6*var(--u));font-variant-numeric:tabular-nums}
#vote .vc.my{background:#FF4F8B}#vote.done .vc{opacity:.35;transform:scale(.94)}#vote.done .vc.win{opacity:1;transform:scale(1.07)}#vote .vt{width:calc(40*var(--u));height:calc(1.1*var(--u));border-radius:9em;background:rgba(255,255,255,.25);overflow:hidden}#vote .vt i{display:block;height:100%;background:#fff;border-radius:9em;transform-origin:0 50%;animation:vt linear both}#vote.done .vt{visibility:hidden}@keyframes vt{to{transform:scaleX(0)}}
@media (orientation:portrait){#vote{--u:min(1.9vw,1vh)}#vote .vs{flex-direction:column;gap:calc(1.6*var(--u))}#vote .vc{width:calc(35*var(--u))}#vote .vc b{left:calc(-1.6*var(--u))}#vote h2{font-size:calc(4.4*var(--u))}}`;
export function createVote({ onPick, onSound = () => {} }) {
  let d = null, B = [], my = -1, over = false;
  const V = {
    get on() { return !!d; },
    // ids — рівні, ms — скільки ще триває з dur; hint — що робити
    open(ids, ms, dur, hint) {
      V.close(); if (!document.getElementById('vote-css')) { const s = document.createElement('style'); s.id = 'vote-css'; s.textContent = CSS; document.head.append(s); }
      d = document.createElement('div'); d.id = 'vote'; my = -1; over = false; d.innerHTML = '<h2>Выбираем трассу</h2><div class="vs">' + ids.map((id, i) => `<button type="button" class="vc" aria-label="Трасса ${i + 1}"><img src="/assets/img/eggs2/${id}.webp?v=1" alt=""><b>${i + 1}</b><span class="vn"><i></i><em>0</em></span></button>`).join('') + '</div><p></p><div class="vt"><i></i></div>';
      d.querySelector('p').textContent = hint; const t = d.querySelector('.vt i').style; t.animationDuration = dur + 'ms'; t.animationDelay = (ms - dur) + 'ms'; B = [...d.querySelectorAll('.vc')]; B.forEach((b, i) => { b.onclick = () => { if (my >= 0 || over) return; my = i; b.classList.add('my'); onSound('tick'); onPick(i); }; }); document.body.append(d);
    },
    counts(n) { if (!d) return; const s = n.reduce((a, b) => a + b, 0) || 1; B.forEach((b, i) => { b.querySelector('em').textContent = n[i] || 0; b.querySelector('.vn i').style.transform = 'scaleX(' + (n[i] || 0) / s + ')'; }); },
    done(w) { if (!d || over) return; over = true; d.classList.add('done'); if (B[w]) B[w].classList.add('win'); d.querySelector('h2').textContent = 'Бежим сюда!'; d.querySelector('p').textContent = '\u00a0'; onSound('pick'); },
    close() { if (d) d.remove(); d = null; B = []; }
  };
  return V;
}
