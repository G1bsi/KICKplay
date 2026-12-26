# paint.py <геометрія> <ім'я> — фарба й нахили спорядження та тканини власного тіла v2 (після bake.py)
from tex import *
import pickle, time
T_ = time.time(); say = lambda *a: print('%5.1f с' % (time.time() - T_), *a)
src, name = sys.argv[1], sys.argv[2]; g = np.load(src + '.npz'); NM = g['names'].astype(str); t = np.load('_texel.npz'); M_ = pickle.load(open('_mesh.pkl', 'rb')); ch, G2, NI, TI, CI = (M_[k] for k in ('ch', 'G2', 'NI', 'TI', 'CI'))
yy, xx, k, k0, P, Ns, L, uvo, C, hint, kd, pn, part, f0, ci, D, AX, fg, b = (t[q] for q in ('yy', 'xx', 'k', 'k0', 'P', 'N', 'L', 'uvo', 'C', 'hint', 'kd', 'pn', 'part', 'f0', 'ci', 'D', 'AX', 'fg', 'b')); n = len(k); pn = pn.astype(str); slot = g['M'][g['I'][k0][:, 0], 1]; mask = g['B'][g['I'][k0][:, 0], 3]
has = lambda *a: np.logical_or.reduce([np.char.startswith(pn, q) for q in a])
adm, mag, bung, belt, strap = has('v1_admin') & (slot == 6), has('v1_mag') & (kd == 2), has('v1_bung'), (pn == 'belt') | has('kstrap'), has('v1_strap', 'b1_sh', 'b2_sh', 'b1_un', 'b2_un', 'v1_handle'); hard = has('v1_buck', 'bbuck', 'v2_rad', 'v2_ant') & ~has('v2_radio'); plate = has('v1_front', 'v1_back', 'v1_cumb', 'v3_collar', 'v2_panel'); pull = has('v1_admin') & (slot == 10); pouch = ~(adm | mag | bung | belt | strap | hard | plate | pull)
ss = smooth; IM = lambda v, bg=0.: (lambda a: (a.__setitem__((yy, xx), v), a)[1])(np.full((H, W) + np.shape(v)[1:], bg, np.float32))
CH = np.full((H, W), -1, np.int32); CH[yy, xx] = ci
def grad(h):
    """похідні висоти вздовж осей панелі, м/м; на краю панелі — в один бік"""
    A = IM(h); r = []
    for ax in (1, 0):
        p, m = np.roll(A, -1, ax), np.roll(A, 1, ax); kp, km = np.roll(CH, -1, ax) == CH, np.roll(CH, 1, ax) == CH; d = np.where(kp, p - A, 0) + np.where(km, A - m, 0); r.append((d / np.maximum(kp.astype(int) + km, 1))[yy, xx] * D)
    return r
# ── основа: справжня поверхня з карт; свої деталі й адмін-підсумок — з самої форми ──
g0 = base2(); hi = Hi(g0, np.isin(g0['M'][:, 1], [6, 9, 10]) & (g0['P'][:, 1] > .75)); Wb = np.zeros((n, 3)); m1 = (kd == 1) & ~adm; Wb[m1] = nat(hi, uvo[m1], C[m1], hint[m1]); say('нормалі з карт')
cr = crease(g['P'], g['I'][np.unique(k0)]); mp = np.full(len(g['I']), -1); mp[np.unique(k0)] = np.arange(len(cr)); own = ~np.isfinite(Wb).all(1) | adm | mag | (np.linalg.norm(Wb, axis=1) < .5); Wc = nz((cr[mp[k0]] * b[..., None]).sum(1)); Wb = np.where(own[:, None], Wc, Wb); bad = (Wb * fg).sum(1) < .25; Wb[bad] = Wc[bad]; say('складки', own.mean(), bad.mean())
# ── відстань до гострого ребра своєї деталі (на пласких гранях L0) ──
ea, eb, ep, en, em = (g[q] for q in ('ea', 'eb', 'ep', 'en', 'em')); de, sv = np.full(n, 1.), np.zeros(n)
for p in np.unique(part):
    q = np.where((part == p) & (kd == 1))[0]; e = np.where(ep == p)[0]
    if not len(q) or not len(e): continue
    for z in range(0, len(q), 20000): qq = q[z:z + 20000]; ok = np.maximum(f0[qq] @ en[e].T, f0[qq] @ em[e].T) > .72; x = L[qq]; a, d_ = ea[e], eb[e] - ea[e]; l2 = np.maximum((d_ ** 2).sum(1), 1e-12); tt = np.clip(((x[:, None] - a[None]) * d_[None]).sum(2) / l2, 0, 1); r = np.linalg.norm(x[:, None] - a[None] - d_[None] * tt[..., None], axis=2); r[~ok] = 1.; j = r.argmin(1); i = np.arange(len(qq)); de[qq] = r[i, j]; sv[qq] = tt[i, j] * np.sqrt(l2[j]) + j * .37
say('краї', np.percentile(de[kd == 1] * 1e3, [5, 25, 50, 75]).round(1))
# ── рельєф, м ──
h = np.zeros(n); fine = ss(700, 1500, D); wt = np.where(plate, .0095, np.where(pouch, .0065, 0)); tape = (wt > 0) * (1 - ss(-.0005, .0005, de - wt)); h += .0008 * (wt > 0) * (1 - ss(-.0007, .0007, de - wt))
nz1, nz2, nz3 = noise(P, 28, 1, 2), noise(P, 75, 2, 2), noise(P, 260, 3, 2); soft = (plate * .0008 + pouch * .0011 + adm * .0009) ; h += soft * nz1 + soft * .35 * nz2
pk = np.exp(-((de - wt) / .007) ** 2) * (wt > 0) * (de > wt); h += .00030 * pk * np.sin(sv * 2 * np.pi / .0115 + 2.2 * nz2)      # тканина морщиться біля строчки
def stitch(d, s, w=.00060, pit=.0031, ln=.64):
    """строчка: d — відстань від лінії, s — уздовж неї → (висота, нитка 0…1, проміжок 0…1)"""
    f = (s / pit) % 1; on = ss(0, .10, f) * (1 - ss(ln, ln + .10, f)); l = np.exp(-(d / w) ** 2); return (.00030 * on - .00022) * l, on * l, (1 - on) * l
sh = np.zeros(n); th = np.zeros(n); gp = np.zeros(n)
def sew(d, s, m): 
    global h, th, gp
    a, b_, c = stitch(d, s); h = h + a * m * fine; th = np.maximum(th, b_ * m * fine); gp = np.maximum(gp, c * m * fine)
sew(de - (wt - .0021), sv, wt > 0)
# верх плитоноски: клапан кишені плити з подвійною строчкою
top = has('v1_front') & (f0[:, 1] > .5); zf = L[:, 2] - (.1005 + .0009 * np.sin(L[:, 0] * 31)); h += .0011 * top * ss(-.0006, .0006, zf); sew(zf - .0028, L[:, 0], top); sew(zf - .0088, L[:, 0], top)
# лямки й пояс: тасьма — дрібні рубчики впоперек і дві строчки вздовж країв
web = belt | strap; h += .00016 * web * np.sin((P[:, 1] * 1.0 + (P[:, 0] + P[:, 2]) * .15) * 2 * np.pi / .0021) * fine; sew(de - .0036, sv, web & (kd == 1))
# адмін-підсумок (cushion у geo.py; L = x, висота, відстань від краю): кайма зі строчкою, блискавка вздовж верху, під нею поле «липучки»
x, y, db = L[:, 0], L[:, 1], L[:, 2]; ed = adm * (1 - ss(.0042, .0048, db)); h += .0004 * ed; yb = y[adm].max() if adm.any() else 0; sew(db - .0023, np.where((y < .006) | (y > yb - .006), x, y), adm); zl = y - .0115; run = 1 - ss(.0635, .0645, np.abs(x)); ztape = adm * (1 - ss(.0050, .0056, np.abs(zl))) * run; chain = adm * (1 - ss(.0020, .0024, np.abs(zl))) * run
tooth = .5 + .5 * np.cos((x / .0021 + .5 * (zl > 0)) * 2 * np.pi); h += -.0006 * ztape + chain * (.0012 + .0007 * tooth * fine); sew(np.abs(zl) - .0070, x, adm & (np.abs(x) < .0650))
vy, vx = np.abs(y - .0310), np.abs(x); loop = adm * (1 - ss(-.0004, .0004, np.maximum(vy - .0092, vx - .050))); h += loop * (.0006 + .00022 * nz3); sew(np.maximum(vy - .0108, vx - .0516), np.where(vy - .0108 > vx - .0516, x, y), adm); tape = np.maximum(tape, ed)
# магазини: ребра на п'яті, утоплене поле
ml = L; mt = mag & (Wc[:, 1] > .5); rib = np.zeros(n); rib = np.where(mag, .5 + .5 * np.cos(ml[:, 2] / .0042 * 2 * np.pi), 0) * mt * (np.abs(ml[:, 0]) < .017) * (np.abs(ml[:, 2]) < .0064); h += .0007 * rib; side = mag & (Wc[:, 1] < .5); h += -.0006 * side * ss(.4, .7, np.cos(ml[:, 1] / .0062 * 2 * np.pi)) * (ml[:, 1] < .017)
h += mag * .00006 * noise(P, 900, 7, 1)
# підсумки з клапаном (flap у geo.py; L — місцеві осі): кант по низу кришки, шви на кутах, тасьма з кнопкою
fp = np.isin(pn, SOFT) & (kd == 2); AXp, hs = g['ax'][np.maximum(part, 0)], g['hs'][np.maximum(part, 0)]; nl = np.einsum('ij,ijk->ik', Wc, AXp); fx, fy, fz = L[:, 0], L[:, 1], L[:, 2]; yl = hs[:, 1] * .10; lid = fp & (fy > yl + .0001); wl = np.minimum(hs[:, 0] * .42, .0105); upf = nl[:, 1] > .75; frn = (nl[:, 2] > .55) & ~upf
tb = lid * (1 - ss(.0066, .0074, fy - yl)); h += .0005 * tb; sew(np.where(lid, fy - yl - .0052, 1), np.where(np.abs(nl[:, 0]) > np.abs(nl[:, 2]), fz, fx), fp); sm_ = np.minimum(np.hypot(np.maximum(np.abs(fx) - hs[:, 0] + .009, 0), np.maximum(np.abs(fz) - hs[:, 2] + .009, 0)), 1); pip = fp & ~upf & (fy > yl + .008); h += .0007 * pip * np.exp(-((sm_ - .0045) / .0013) ** 2)
ring_ = fp & upf; dtop = np.minimum(hs[:, 0] - np.abs(fx), hs[:, 2] - np.abs(fz)); sew(np.where(ring_, dtop - .0135, 1), np.where(hs[:, 0] - np.abs(fx) < hs[:, 2] - np.abs(fz), fz, fx), fp)
st = fp & (np.abs(fx) < wl + .001) & (upf & (fz > -hs[:, 2] * .15) | frn & (fy > yl - .017)); se = np.minimum(wl - np.abs(fx), np.where(frn, fy - (yl - .017), 1)); kst = st * ss(0, .0008, se); h += .0011 * kst + .00012 * kst * np.sin((np.where(upf, fz, fy)) * 2 * np.pi / .0021) * fine; sew(np.where(st, se - .0024, 1), np.where(upf, fz, fy), fp); rs = np.where(fp & frn, np.hypot(fx, fy - (yl - .0085)), 1.); snap = 1 - ss(.0050, .0056, rs); h += snap * (.0012 * np.sqrt(np.clip(1 - (rs / .0056) ** 2, 0, 1)) + .0004); tape = np.maximum(tape, tb)
h += fp * (.0010 * nz1 + .00035 * nz2) + fp * lid * .00028 * np.exp(-((fy - yl - .013) / .006) ** 2) * np.sin((fx + fz) * 2 * np.pi / .0105 + 2.4 * nz2)
gx, gy = grad(h); ex, ey = AX[:, 0], AX[:, 1]; tx, ty = ex - (ex * fg).sum(1)[:, None] * fg, ey - (ey * fg).sum(1)[:, None] * fg; lim = lambda v: np.clip(v, -.9, .9); Wn = nz(Wb - lim(gx)[:, None] * tx - lim(gy)[:, None] * ty); say('рельєф')
# ── нахили для шейдера ──
q = G2['U2'][NI[k]] * [W, H]; p3 = G2['P'][NI[k]]; s_, r_ = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; A, B_ = p3[:, 1] - p3[:, 0], p3[:, 2] - p3[:, 0]; det = s_[:, 0] * r_[:, 1] - s_[:, 1] * r_[:, 0]; det = np.where(np.abs(det) < 1e-9, 1e-9, det)[:, None]; Pu, Pv = (A * r_[:, 1:] - B_ * s_[:, 1:]) / det, (B_ * s_[:, :1] - A * r_[:, :1]) / det
def surfgrad(Pu, Pv): E_, F_, G_ = (Pu * Pu).sum(1), (Pu * Pv).sum(1), (Pv * Pv).sum(1); d = np.maximum(E_ * G_ - F_ * F_, 1e-24)[:, None]; return (Pu * G_[:, None] - Pv * F_[:, None]) / d, (Pv * E_[:, None] - Pu * F_[:, None]) / d
gu, gv = surfgrad(Pu, Pv); mm = np.maximum(np.linalg.norm(gu, axis=1), np.linalg.norm(gv, axis=1)); wnn = np.maximum((Wn * Ns).sum(1), .2)[:, None]; tt = Wn / wnn - Ns; nxy = np.stack([mm * (tt * Pu).sum(1), mm * (tt * Pv).sum(1)], 1); over = np.linalg.norm(nxy, axis=1); nxy *= np.minimum(1, .985 / np.maximum(over, 1e-9))[:, None]; say('нахил понад 45°: %.1f %%' % (100 * (over > 1).mean()))
# ── затінення ──
ev = ((xx % 2 == 0) & (yy % 2 == 0)) | (D < 420); pts = np.concatenate([P[ev] + Wb[ev] * .0004, nz(Wb[ev] * .6 + Ns[ev] * .4), mask[ev][:, None]], 1).astype(np.float32); pts.tofile('_ao_in.f32'); np.savez('_ao_mesh.npz', P=g['P'].astype(np.float32), I=g['I'].astype(np.int32), B=g['B']); subprocess.run(['node', TD + 'ao.mjs', HERE + '_ao_mesh.npz', HERE + '_ao_in.f32', HERE + '_ao_out.f32', '128'], check=True); ao_ = np.fromfile('_ao_out.f32', np.float32); A = np.zeros((H, W), np.float32); Z = A.copy(); A[yy[ev], xx[ev]] = ao_; Z[yy[ev], xx[ev]] = 1; bl = lambda a: cv2.GaussianBlur(a, (0, 0), 1.1); ao = (bl(A) / np.maximum(bl(Z), 1e-4))[yy, xx]; say('затінення', np.percentile(ao, [2, 10, 50, 90]).round(2))
np.savez('_paint.npz', fp=fp, kst=kst, snap=snap, pip=pip * np.exp(-((sm_ - .0045) / .0015) ** 2), pull=pull, ao=ao, h=h, nxy=nxy, th=th, gp=gp, tape=tape, de=de, nz1=nz1, nz2=nz2, nz3=nz3, chain=chain, ztape=ztape, loop=loop, rib=rib, tooth=tooth, adm=adm, mag=mag, bung=bung, belt=belt, strap=strap, hard=hard, plate=plate, pouch=pouch, Wn=Wn, wt=wt, slot=slot); say('готово')
