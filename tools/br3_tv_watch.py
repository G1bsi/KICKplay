"""tools/br3_tv_watch.py — аркуші й смужки кадрів із запису br3_tv_watch.mjs (викликає він сам)."""
import sys, os, json, subprocess, bisect
from PIL import Image, ImageDraw, ImageFont
cmd, out, a = sys.argv[1], sys.argv[2], sys.argv[3:]
def arg(k, d):
    return type(d)(a[a.index('--' + k) + 1]) if '--' + k in a else d
L = json.load(open(os.path.join(out, 'log.json'), encoding='utf-8')); V = os.path.join(out, 'show.mp4')
F = [q for q in L['f'] if q[1] >= 0]; T0 = L.get('t0', 0); names = {n[0]: n[1] for n in L.get('names', []) if n}; kind = {n[0]: n[3] for n in L.get('names', []) if n}
R = bool(L.get('replay')); wall = [q[0] for q in F]; shows = [q[1] for q in F]; PT = [q[0] for q in L.get('pics', [])]; font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 15)
who = lambda i: names.get(i, '-') if i is not None and i >= 0 else '-'
def frames(ts, w):
    """кадри відео в миті ts (секунди відео): один прохід ffmpeg на всі"""
    if R:
        res = []
        for t in ts:
            i = min(range(len(PT)), key=lambda k: abs(PT[k] - t)); im = Image.open(os.path.join(out, 'f', L['pics'][i][1])); res.append(im.resize((854, 480), Image.BOX).resize((w, w * 9 // 16), Image.LANCZOS) if abs(PT[i] - t) < .06 or t > PT[-1] else Image.new('RGB', (w, w * 9 // 16), (90, 0, 90)))
        return res
    ns = [max(0, int(round(t * 30))) for t in ts]; want = sorted(set(ns)); lo, hi = want[0], want[-1]; h = w * 9 // 16
    p = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-ss', f'{lo / 30:.4f}', '-i', V, '-frames:v', str(hi - lo + 1), '-vf', f'scale={w}:{h}', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    got, n, s = {}, lo, set(want)
    while n <= hi:
        b = p.stdout.read(w * h * 3)
        if len(b) < w * h * 3: break
        if n in s: got[n] = Image.frombytes('RGB', (w, h), b)
        n += 1
    p.kill(); blank = Image.new('RGB', (w, h), (90, 0, 90)); return [got.get(n, blank) for n in ns]
def at_show(t):
    """мить показу t → секунда відео (перший кадр сторінки з таким часом)"""
    if R:
        i = min(bisect.bisect_left(shows, t - 1e-3), len(F) - 1); return t, F[i]
    for i, q in enumerate(F):
        if q[1] >= t: return (q[0] - T0) / 1000, q
    return None, None
def info(vt):
    if R: return F[min(bisect.bisect_left(shows, vt - 1e-3), len(F) - 1)] if vt <= shows[-1] + .1 else None
    i = max(0, bisect.bisect_right(wall, T0 + vt * 1000) - 1); return F[i] if F else None
def sheet(items, cols, w, path):
    h = w * 9 // 16; im = Image.new('RGB', (cols * (w + 4), -(-len(items) // cols) * (h + 22)), (24, 24, 24)); d = ImageDraw.Draw(im); pics = frames([i[0] for i in items], w)
    for k, ((_, cap, col), pic) in enumerate(zip(items, pics)):
        x, y = k % cols * (w + 4), k // cols * (h + 22); im.paste(pic, (x, y + 20)); d.text((x + 3, y + 1), cap, font=font, fill=col)
    im.save(path, quality=88); print(path)
cap = lambda q: f"{q[1]:.1f} {q[3] or q[2]}{' ПОВТОР' if q[2] == 'replay' else ''} {who(q[4])}" + (f" / {who(q[5])}" if q[5] is not None and q[5] >= 0 else '') if q else ''
if cmd == 'sheet':
    st, cols, rows, w = arg('step', 1.0), arg('cols', 6), arg('rows', 7), arg('tile', 320); fr, to = arg('from', 0.0), arg('to', 1e9); v0 = 0 if R else (F[0][0] - T0) / 1000; v1 = PT[-1] + .5 if R else (L['f'][-1][0] - T0) / 1000 + 6
    ts = []; t = v0 + fr
    while t < min(v1, v0 + to): ts.append(t); t += st
    per = cols * rows; pre = arg('name', 'sheet')
    for p in range(0, len(ts), per):
        it = []; prev = None
        for t in ts[p:p + per]:
            q = info(t); key = q and (q[3], q[4]); it.append((t, cap(q), (120, 255, 120) if key != prev else (220, 220, 220))); prev = key
        sheet(it, cols, w, os.path.join(out, f'{pre}_{p // per:02d}.jpg'))
if cmd == 'kills':
    H = {i for i, k in kind.items() if k != 2}; D = [d for d in L['dead'] if d['id'] in H or d['by'] in H]; off = [-2.5, -1.5, -.8, -.3, 0.1, .5, 1.0, 1.8]; rows = arg('rows', 7); w = arg('tile', 320); only = arg('all', 0)
    if only: D = L['dead']
    for p in range(0, len(D), rows):
        it = []
        for d in D[p:p + rows]:
            for j, o in enumerate(off):
                vt, q = at_show(d['t'] + o)
                if vt is None: vt, q = 0, None
                it.append((vt, (f"{who(d['by'])} > {who(d['id'])}  {d['t']:.1f}" if j == 0 else f"{o:+.1f} {cap(q)[len(str(q[1])) + 1:] if q else ''}")[:46], (255, 210, 90) if j == 0 else (220, 220, 220)))
        sheet(it, len(off), w, os.path.join(out, f'kills_{p // rows:02d}.jpg'))
if cmd == 'strip':
    fr, n, st, w = arg('from', 0.0), arg('n', 24), arg('step', .1), arg('tile', 420); v, _ = at_show(fr); it = []
    for k in range(n):
        t = v + k * st; it.append((t, cap(info(t)), (220, 220, 220)))
    sheet(it, arg('cols', 6), w, os.path.join(out, arg('name', f'strip_{fr:.0f}') + '.jpg'))
