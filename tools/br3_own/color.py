# color.py <геометрія> <ім'я> — колір, складання карт і файл сітки (після paint.py)
from tex import *
import pickle, time
T_ = time.time(); say = lambda *a: print('%5.1f с' % (time.time() - T_), *a)
src, name = sys.argv[1], sys.argv[2]; g = np.load(src + '.npz'); t = np.load('_texel.npz'); q_ = np.load('_paint.npz'); M_ = pickle.load(open('_mesh.pkl', 'rb')); ch, G2, NI, TI, CI, SC = (M_[k] for k in ('ch', 'G2', 'NI', 'TI', 'CI', 'SC'))
globals().update({k: t[k] for k in ('yy', 'xx', 'P', 'N', 'L', 'fg', 'D')}); globals().update({k: q_[k] for k in q_.files}); Ns = t['N']; N = 2048; n = len(yy); ss = smooth
F = np.ones((n, 3)) * (1 + .11 * nz1 + .07 * nz2 + .05 * nz3)[:, None]; mul = lambda v, m: F.__imul__((1 + (np.asarray(v) - 1) * np.asarray(m, float)[:, None] if np.ndim(v) else 1 + (v - 1) * np.asarray(m, float)[:, None]))
mul(.80, tape * ~adm); mul(.94, tape * adm); mul(.86, belt | strap); mul(np.array([.97, 1., 1.03]), np.isin(slot, [6, 9]) & ~bung)      # нейлон холодніший за сукно: у теплому сонці інакше рудий
wear = np.exp(-(de / .0018) ** 2) * np.clip(.55 + .75 * nz2, 0, 1) * (plate | pouch | adm); mul(1.45, wear * .8)
mul(.50, loop); mul(.62, ztape); mul(.55, np.clip(chain, 0, 1)); mul(1.5, chain * tooth * .8); mul(np.array([.25, .26, .28]), bung); mul(2.2, bung * (np.cos((L[:, 1] * 1.3 + L[:, 2] * 1.3 + L[:, 0]) * 2 * np.pi / .0052) > .5) * .5)
mul(np.array([.85, .85, .9]) * 1.1, pull); mul(.80, kst * fp); mul(1.22, pip * .8); mul(np.array([.20, .24, .34]), snap); mul(1.55, th * .6); mul(.62, gp * .8); mul(1.25, mag * .7 * np.clip(nz3 + .4, 0, 1)); mul(1.35, mag * rib * .5)
dirt = np.clip(nz1 * .9 + .25, 0, 1) * ss(.3, .9, Wn[:, 1]) * ~(mag | hard | bung | pull); mul(1.14, dirt)
ao = np.maximum(ao, np.where(adm, .62, .34)); F *= (.34 + .66 * ss(.02, .85, ao))[:, None]      # тексель, схований під сусідньою деталлю, видно лише на стику: темний, але не чорний
c, nm, A = np.zeros((H, W, 3), np.float32), np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32); c[yy, xx] = np.clip(F * .5, 0, 1); nm[yy, xx] = np.concatenate([nxy * .5 + .5, (.26 + .74 * ao)[:, None]], 1); A[yy, xx] = 1
# ── тканина: карти художника в новому масштабі ──
T = np.load(ART + '/tex/paint.npz'); S1, S2 = T['fac'].astype(np.float32), T['nm'].astype(np.float32); area = {}
for q in ch:
    if not q['cloth']: continue
    s_ = int(g['M'][g['I'][q['t'][0], 0], 1]); k = q['k'] * TM; px = q['uv'] * q['k'] + q['o']; x0, y0 = np.floor(px.reshape(-1, 2).min(0)).astype(int) - MRG; x1, y1 = np.ceil(px.reshape(-1, 2).max(0)).astype(int) + MRG; m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    for p in np.round((px - [x0, y0]) * 16).astype(np.int32): cv2.fillConvexPoly(m, p, 1, shift=4)
    m = cv2.dilate(m, np.ones((2 * MRG - 1,) * 2, np.uint8)) > 0; X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1)); m &= (X >= 0) & (Y >= 0) & (X < W) & (Y < H); u, v = ((X + .5 - q['o'][0]) / k - .5).astype(np.float32), ((Y + .5 - q['o'][1]) / k - .5).astype(np.float32); f = max(1, int(round(1 / k))); rd = lambda S: cv2.remap(S if f < 2 else cv2.blur(S, (f, f)), u, v, cv2.INTER_CUBIC if f < 2 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[m]; a, b = rd(S1), rd(S2)
    if s_ == 4: a = a * .74      # черевики темніші: пил на них кладе шейдер
    if s_ == 9: a = a * .82
    c[Y[m], X[m]] = a; nm[Y[m], X[m]] = b; A[Y[m], X[m]] = 1; area[s_] = area.get(s_, 0) + int(m.sum())
say('тканина, текселів', area)
def spread(a, m, r=4):      # край панелі — найближчий тексель (нахили не змішуємо), далі — розмита заливка
    _, lb = cv2.distanceTransformWithLabels((m == 0).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL); d = _; y, x = np.nonzero(m); t_ = np.zeros((lb.max() + 1, 2), np.int64); t_[lb[y, x]] = np.stack([y, x], 1); w = t_[lb]; e = a[w[..., 0], w[..., 1]]; return e, (d <= r)
c2, k2 = spread(c, A); n2, _ = spread(nm, A); c = fill(np.where(k2[..., None], c2, 0).astype(np.float32), k2.astype(np.float32)); nm = fill(np.where(k2[..., None], n2, 0).astype(np.float32), k2.astype(np.float32))
C8, N8 = np.uint8(np.clip(srgb(np.clip(c, 0, 1)), 0, 1) * 255 + .5), np.uint8(np.clip(nm, 0, 1) * 255 + .5); C8.tofile(name + '_c.raw'); N8.tofile(name + '_n.raw'); Image.fromarray(np.concatenate([C8, N8], 1)).save(name + '_tex.jpg', quality=88)
for a, s, qv in ((C8, '_c', 80), (N8, '_n', 82)): Image.fromarray(a).save(name + s + '.webp', 'WEBP', quality=qv, method=6); print(name + s, os.path.getsize(name + s + '.webp') // 1024, 'КБ')
G2['M'] = G2['M'].copy(); gk = G2['mm'] > 0; G2['M'][gk, 0] = 255; G2['M'][:, 2] = np.clip(np.round(G2['mm'] * 50), 0, 255); G2['M'][gk, 2] = np.maximum(G2['M'][gk, 2], 1)
np.savez('_' + name + '.npz', P=G2['P'].astype(np.float32), N=G2['N'].astype(np.float32), U2=G2['U2'].astype(np.float32), I=NI.astype(np.int32), B=G2['B'], M=G2['M']); us = 1 / (SC * 806 * TM) * W / N; subprocess.run(['node', TD + 'mk.mjs', '_' + name + '.npz', name + '.bin', str(W), str(H), '%.5f' % us], check=True); say('us', us)
