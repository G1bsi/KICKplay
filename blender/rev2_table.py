# rev2_table.py — стільниця для сцени револьвера: старий дубовий стіл під темною олією (плитка 64 см, дошки вздовж V).
# Звичайний python (numpy + OpenCV), «ліплення» — функціями br3_tex_lib/br3_tex_build:
#   python blender/rev2_table.py <тека> [--n 2048] [--out 1280] [--view]
# Пише table_c.webp (колір, sRGB) і table_n.webp (R, G — нахил, B — шорсткість); --view — ще й знімок під низьким світлом.
import sys, os, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np, cv2
from PIL import Image
from br3_tex_lib import *
from br3_tex_build import boards, grain, checks
MM = .001

def table(T):
    nz = T.nz; K = boards(T, 5, 1, gap=1.5, joints=0, wv=.08); G = grain(T, K, 10, ring=2.9, knots=.30, wild=1.1); r, d = K['r'], K['d']
    por = checks(T, K, 30, 2.2, 17, .95, .7) * (.35 + .65 * ss(.1, .7, 1 - G['lw'])); ck = checks(T, K, 33, 8, 210, 2.75, .7)                                      # пори дуба — короткі темні риски; кілька довгих тріщин
    groove = ss(1.1, -.5, d); edge = np.exp(-np.clip(d, 0, None) / 5.5)                                                                                       # щілина між дошками й обтерте ребро
    W = pal(H('4d3827', '5f4630', '70543b', '7d6048'), np.clip(.48 + (r(14) - .5) * .75 + .15 * nz(210, 4, 40, asp=(.3, 2.2)), 0, 1))
    W = mulc(W, np.exp(-.40 * (G['lw'] - .35) * (1 + .45 * nz(110, 3, 41, asp=(.4, 2))) + .12 * G['fib'] + .10 * G['fine'])); W = mulc(W, 1 - .55 * por); W = over(W, H('2f1f15'), .62 * G['kn'] + .32 * G['halo'])
    # потертість: де терли ліктями й посудом, олія зійшла — світліше й матовіше; під нею дерево сіріше
    q = nz(230, 5, 47, gain=.60) * .62 + nz(26, 5, 48, asp=(.45, 2.6), gain=.70) * .42 + .22 * G['fib'] + .55 * edge * ss(-.6, .9, nz(70, 4, 49, asp=(.5, 2.2))) + .22 * (G['lw'] - .4); worn = ss(.72, 1.75, q)
    C = lerp(mulc(W, F4([.60, .50, .42])), over(mulc(W, 1.02), H('7b6a56'), .34), worn)
    rs = T.rng(3); g = T.walks(150, (.012, .19), .005, 46, wander=.05); scr = T.lines(g, w=.35, val=list(rs.uniform(.12, .85, 400)[:len(g)]) if len(g) <= 400 else .4); g2 = T.walks(9, (.05, .24), .006, 47, wander=.03); cut = T.lines(g2, w=.75, val=.95) * ss(-1.2, .3, nz(60, 3, 50))      # подряпини й сліди ножа
    C = over(C, H('98805f'), .34 * scr * ss(-.8, 1, nz(80, 3, 55))); C = over(C, H('1a120c'), .62 * cut)
    # вм'ятини, плями, темний бруд у щілинах і порах
    dent = np.zeros((T.n, T.n), F4)
    for k in range(26): c = rs.uniform(0, T.S, 2); R_ = rs.uniform(1.0, 3.4); a = rs.uniform(0, 3.14); X = (T.x - c[0] + T.S / 2) % T.S - T.S / 2; Y = (T.y - c[1] + T.S / 2) % T.S - T.S / 2; u, v = X * np.cos(a) + Y * np.sin(a), Y * np.cos(a) - X * np.sin(a); dent = np.maximum(dent, np.exp(-((u * 1000 / R_) ** 2 + (v * 1000 / (R_ * rs.uniform(.35, .9))) ** 2)) * rs.uniform(.4, 1))
    st = ss(.55, 2.1, nz(150, 6, 57, asp=(.8, 1.3), gain=.62)); C = over(C, H('20160f'), .42 * st); C = mulc(C, 1 - .30 * dent); C = over(C, H('150e09'), .88 * groove + .75 * ck); C = over(C, H('17100b'), .30 * np.exp(-np.clip(d, 0, None) / 2.6))
    # висота, мм
    u = K['p'] / K['A']; h = (r(10) - .5) * .30 + .35 * (r(11) - .35) * (u * u - .35) + .085 * (G['lw'] - .4) + .045 * G['fib'] + .02 * G['fine'] - .11 * por - .35 * ck - .10 * scr - .26 * cut - .42 * dent - 1.9 * groove - .55 * np.exp(-np.clip(d, 0, None) / 1.4) - .05 * worn + nz(260, 3, 58) * .14 + nz(24, 3, 59) * .012
    smear = nz(95, 5, 60, asp=(1.6, .8), gain=.62); ro = .335 + .045 * smear + .05 * nz(330, 3, 61) + .20 * worn + .13 * por + .16 * scr + .30 * cut + .45 * groove + .06 * st + .03 * G['fib']
    # сліди склянок: тонке кільце, де лак трохи побілів (лише блиск, майже без кольору — повтор плитки не впадає в око)
    ring = np.zeros((T.n, T.n), F4)
    for k in range(2): c = rs.uniform(0, T.S, 2); R_ = rs.uniform(30, 38); dd = np.hypot((T.x - c[0] + T.S / 2) % T.S - T.S / 2, (T.y - c[1] + T.S / 2) % T.S - T.S / 2) * 1000; ring = np.maximum(ring, np.exp(-((dd - R_ + nz(30, 3, 62) * .5) / 1.3) ** 2) * ss(-.5, .9, nz(60, 3, 63 + k)))
    C = over(C, H('8b745a'), .12 * ring); ro = ro + .14 * ring
    return dict(c=np.clip(C, 0, 1), h=h * MM, r=np.clip(ro, .2, .95))

if __name__ == '__main__':
    a = sys.argv[1:]; out = a[0]; N = int(a[a.index('--n') + 1]) if '--n' in a else 2048; M = int(a[a.index('--out') + 1]) if '--out' in a else 1280; t0 = time.time(); os.makedirs(out, exist_ok=True)
    T = Tile(.64, N, 77); m = table(T); n = T.nrm(m['h']); rs = lambda x: cv2.resize(x, (M, M), interpolation=cv2.INTER_AREA)
    c = rs(m['c'].astype(F4)); n2 = rs(n.astype(F4)); n2 /= np.linalg.norm(n2, axis=2, keepdims=True); rg = rs(m['r'].astype(F4)); L = c @ np.array([.2126, .7152, .0722])
    # легка різкість після зменшення, щоб волокна не «змилились»
    c = np.clip(c + .35 * (c - cv2.GaussianBlur(np.concatenate([c, c], 0)[:M], (0, 0), .8)), 0, 1)
    Image.fromarray((srgb(c) * 255 + .5).astype(np.uint8)).save(out + '/table_c.webp', quality=68, method=6)
    p = np.stack([n2[..., 0] / n2[..., 2] * .9 * .5 + .5, -n2[..., 1] / n2[..., 2] * .9 * .5 + .5, rg], -1); Image.fromarray((np.clip(p, 0, 1) * 255 + .5).astype(np.uint8)).save(out + '/table_n.webp', quality=71, method=6)
    print('світлість %.3f (%.3f…%.3f), шорсткість %.2f, нахил 99%% %.2f, байти %d + %d, %.0f с' % (L.mean(), np.percentile(L, 1), np.percentile(L, 99), rg.mean(), np.percentile(np.hypot(n2[..., 0], n2[..., 1]), 99), os.path.getsize(out + '/table_c.webp'), os.path.getsize(out + '/table_n.webp'), time.time() - t0))
    if '--view' in a:   # ліворуч уся плитка 2×2, праворуч шматок 20 см: світло зліва-спереду під 25°
        l = np.array([-.62, .55, .52]); l /= np.linalg.norm(l); nl = np.clip(n2 @ l, 0, 1)[..., None]; v = np.array([0, -.5, .866]); hh = l + v; hh /= np.linalg.norm(hh); a2 = (rg ** 4)[..., None]; nh = np.clip(n2 @ hh, 0, 1)[..., None]; I = c * nl * 2.2 + .04 * a2 / (np.pi * (nh * nh * (a2 - 1) + 1) ** 2) * nl * 1.2 + c * .25
        t = cv2.resize(np.tile(I, (2, 2, 1)), (1000, 1000), interpolation=cv2.INTER_AREA); z = int(.20 / .64 * M); q = cv2.resize(I[M // 5:M // 5 + z, M // 3:M // 3 + z], (1000, 1000), interpolation=cv2.INTER_CUBIC); Image.fromarray((srgb(np.concatenate([t, q], 1)) * 255).astype(np.uint8)).save(out + '/table_view.png')
