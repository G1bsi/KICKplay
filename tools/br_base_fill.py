# Військова частина: земля всередині паркану рівна аж до самого паркану (раніше по кутах були ями, де можна сховатися).
#   python tools/br_base_fill.py   — міняє рельєф у bigmap.json і bigmap.glb, ставить рослини поруч на нову висоту; повторний запуск нічого не псує
import json, math, os, struct
import numpy as np
O = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models', 'br'); JP, GP = os.path.join(O, 'bigmap.json'), os.path.join(O, 'bigmap.glb')
J = json.load(open(JP, encoding='utf-8')); E, ST, N = J['e'], J['step'], J['n']; H = np.array(J['h'], float).reshape(N, N) / 100; Y = 27.0
W = np.array([(p[1], p[3]) for p in J['place'] if p[0] == 'L_Bwatch']); c = W.mean(0); C = c + (W - c) * (1 + 3.0 / np.linalg.norm(W - c, axis=1))[:, None]     # кути паркану
o = np.argsort(np.arctan2(C[:, 1] - c[1], C[:, 0] - c[0])); C = C[o]
def inside(x, z):                                                                          # відстань до краю, + усередині
    d = 1e9
    for a, b in zip(C, np.roll(C, -1, 0)): n = np.array([-(b - a)[1], (b - a)[0]]); n /= np.linalg.norm(n); d = min(d, (np.array([x, z]) - a) @ n)
    return d
def gr(H, x, z): fx, fz = (x + E) / ST, (z + E) / ST; i, j = int(fx), int(fz); u, v = fx - i, fz - j; return (H[j, i] * (1 - u) + H[j, i + 1] * u) * (1 - v) + (H[j + 1, i] * (1 - u) + H[j + 1, i + 1] * u) * v
H0 = H.copy(); n = 0
for j in range(N):
    for i in range(N):
        x, z = i * ST - E, j * ST - E
        if abs(x - c[0]) > 130 or abs(z - c[1]) > 130 or math.hypot(x - 304, z + 196) < 34: continue      # біля воріт лишаємо як є: там полотно дороги
        d = inside(x, z)
        if d > -5.7 and H[j, i] < Y: H[j, i] = Y; n += 1                                   # клітинка 4 м (діагональ 5.7): усі її кути під парканом — на рівні майданчика
        elif -42 < d <= -5.7: H[j, i] = max(H[j, i], Y - (-d - 5.7) * .85)                  # насип назовні, не стрімкіший за 40°, до самої землі
ch = np.argwhere(np.abs(H - H0) > .005); J['h'] = np.round(H * 100).astype(int).reshape(-1).tolist()
b = bytearray(open(GP, 'rb').read()); jl = struct.unpack_from('<I', b, 12)[0]; g = json.loads(bytes(b[20:20 + jl])); pr = g['meshes'][0]['primitives'][0]
def acc(k, dt): a = g['accessors'][k]; return np.frombuffer(b, dt, a['count'] * 3, 28 + jl + g['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, 3), a
A, a = acc(pr['attributes']['POSITION'], np.float32); idx = {}
for q, (x, _, z) in enumerate(A): idx.setdefault((round(float(x), 1), round(float(z), 1)), []).append(q)
na = g['accessors'][pr['attributes']['NORMAL']]; m = 0; print('нормалі', na['componentType'], na.get('normalized'))
for j, i in ch:
    for q in idx.get((round(i * ST - E, 1), round(j * ST - E, 1)), []): A[q, 1] = H[j, i]; m += 1
if na['componentType'] == 5126:
    NR, _ = acc(pr['attributes']['NORMAL'], np.float32)
    for j, i in {(j + dj, i + di) for j, i in ch for dj in (-1, 0, 1) for di in (-1, 0, 1)}:
        v = np.array([H[j, i - 1] - H[j, i + 1], 2 * ST, H[j - 1, i] - H[j + 1, i]]); v /= np.linalg.norm(v)
        for q in idx.get((round(i * ST - E, 1), round(j * ST - E, 1)), []): NR[q] = v
open(GP, 'wb').write(bytes(b)); mv = 0; keep = []
for p in J['place']:                                                                       # рослини й каміння на насипі піднімаються разом із землею; опори більше не потрібні
    if p[0] == 'S_skirt' or (p[0] == 'S_pad' and abs(p[1] - c[0]) < 130 and abs(p[3] - c[1]) < 130): continue
    if abs(p[1] - c[0]) < 130 and abs(p[3] - c[1]) < 130 and p[0][:2] != 'L_B':
        d = gr(H, p[1], p[3]) - gr(H0, p[1], p[3])
        if d > .02 and p[0][:3] not in ('L_B', 'S_s', 'S_c', 'S_p'): p[2] = round(p[2] + d, 2); mv += 1
    keep.append(p)
J['place'] = keep; json.dump(J, open(JP, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); print('точок рельєфу', len(ch), 'у GLB', m, 'рослин піднято', mv, 'записів', len(keep))
