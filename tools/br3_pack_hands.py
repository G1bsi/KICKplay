# br3_pack_hands.py — рукавиці й зброя художників → дані гри: скелет, хвати (JSON для tools/br3_pack_hands.mjs) і стислі текстури.
#   python tools/br3_pack_hands.py rig <тека art> <куди.json>      скелет руки, згини спокою, усі хвати з art/hands/grips.npz
#   python tools/br3_pack_hands.py tex <тека art> <тека tex>       arms_c, arms_n (+ -lite), gun_<назва>_c, _n (+ -lite)
# Числа рахує сам файл художника blender/br3_hands_anim.py (лише читаємо): тут — нічого свого, крім запису. Осі: X праворуч, Y уперед, Z угору; метри.
import sys, os, json
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(ROOT, 'blender'))
sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]; ART = a[1]; f4 = np.float32

def rig():
    sys.argv = ['x', '--out', ART + '/hands', '--gun', ART + '/rifle']; import br3_hands_anim as H
    M = lambda m: [round(float(x), 6) for x in np.r_[np.asarray(m)[:3, :3].reshape(-1), np.asarray(m)[:3, 3] / 1000]]      # 9 чисел повороту (рядками) + місце, м
    g = np.load(ART + '/hands/grips.npz'); n = [k[:-2] for k in g.files if k.endswith('_W')]
    o = dict(bones=list(H.BN), par=[int(x) for x in H.PAR], rest=[M(m) for m in H.RM], loc=[M(m) for m in H.LOC], bind=[[float(v) for v in H.BIND[k]] for k in H.ORD], bth=[float(v) for v in H.BTH],
        hold={k: dict(W=M(g[k + '_W']), p=[round(float(v), 3) for v in g[k][6:]]) for k in n}, pose={k.lower(): [float(v) for v in getattr(H, k)] for k in ('OPEN', 'RELX', 'FLAT', 'REL') if hasattr(H, k)},
        mc=[float(v) / 1000 for v in H.MC], magc=[float(v) / 1000 for v in H.MAGC], sho={k: [float(v) / 1000 for v in H.SHO[k]] for k in 'RL'}, pole={k: [float(v) for v in H.POLE[k]] for k in 'RL'}, l=[H.L1 / 1000, H.L2 / 1000])
    json.dump(o, open(a[2], 'w')); print('хватів', len(n), ':', ', '.join(n))

lin = lambda v: np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4); srgb = lambda v: np.where(v <= .0031308, v * 12.92, 1.055 * np.maximum(v, 1e-6) ** (1 / 2.4) - .055)
rd = lambda f: np.asarray(Image.open(f).convert('RGB'), f4) / 255
def down(x, s): return x if x.shape[0] == s else np.stack([np.asarray(Image.fromarray(x[..., i].astype(f4), 'F').resize((s, s), Image.BOX)) for i in range(3)], -1)
def put(x, f, q): Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)).save(f, quality=q, method=6); return os.path.getsize(f) / 1024
# випуклість із карти нормалей: шви й складки темніші, гребені й ребра світліші — інакше тканина читається як гума, а зброя як пластмаса
def cavity(nrm, k):
    n = nrm * 2 - 1; h = np.zeros(n.shape[:2], f4)
    for r in (1, 3, 7): h += (np.roll(n[..., 0], -r, 1) - np.roll(n[..., 0], r, 1) - np.roll(n[..., 1], -r, 0) * -1 + np.roll(n[..., 1], r, 0) * -1) * (.5 / r ** .35)
    return np.clip(1 + k * h, .50, 1.45)[..., None]
def pack(col, nrm, orm, name, s, qc, qn, out, ao_k, cav=0):
    o = down(orm, s); c = down(lin(col) * (1 - ao_k + ao_k * orm[..., :1]) * (cavity(nrm, cav) if cav else 1), s); n = down(nrm, s) * 2 - 1; L = np.clip(np.linalg.norm(n, axis=2), .5, 1); n /= np.maximum(np.linalg.norm(n, axis=2)[..., None], 1e-6)
    ro = np.sqrt(np.clip(o[..., 1] ** 2 + np.clip((1 - L) * .8, 0, .25), 0, 1)); B = np.stack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, ro], -1); return put(srgb(c), out + '/' + name[0], qc) + put(B, out + '/' + name[1], qn)
def tex():
    T = a[2]; h = ART + '/hands/arms_'; c, n, o = rd(h + 'col.png'), rd(h + 'nrm.png'), rd(h + 'orm.png'); print('руки 1024 %.0f КБ, 512 %.0f КБ' % (pack(c, n, o, ('arms_c.webp', 'arms_n.webp'), 1024, 80, 80, T, .70, .38), pack(c, n, o, ('arms_c-lite.webp', 'arms_n-lite.webp'), 512, 68, 68, T, .70, .38)))
    S = {'rifle': 1024, 'carbine': 896, 'sniper': 896, 'smg': 768, 'shotgun': 768, 'pistol': 640, 'kit': 1024}; tot = 0
    for g in S:
        r = ART + '/rifle/' + g; q = '_2048.png' if os.path.exists(r + '_col_2048.png') else '_1024.png'
        if not os.path.exists(r + '_col' + q): print('  нема текстур:', g); continue
        c, n, o = (rd(r + '_' + k + q) for k in ('col', 'nrm', 'orm')); k = pack(c, n, o, ('gun_%s_c.webp' % g, 'gun_%s_n.webp' % g), S[g], 72, 70, T, .5, .35); l = pack(c, n, o, ('gun_%s_c-lite.webp' % g, 'gun_%s_n-lite.webp' % g), 512 if g == 'rifle' else 384, 62, 62, T, .35); tot += k; print('  %s %d: %.0f КБ, легка %.0f КБ' % (g, S[g], k, l))
    print('зброя разом %.0f КБ' % tot)
{'rig': rig, 'tex': tex}[a[0]]()
