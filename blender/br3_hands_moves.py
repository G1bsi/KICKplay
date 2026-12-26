# br3_hands_moves.py — спільні рухи рук без огляду на зброю (br3): граната, бинт, аптечка, напій, двері, перелаз, вікно, парашут, підняти річ.
# Окремо не запускається: його викликає blender/br3_hands_anim.py (етап clips). Простір «лінза», міліметри; ліва рука — у дзеркальному просторі.
# Правила ваги (ART.md, розд. 6): кожна поза має прихід, перехід за точку й заспокоєння; дві руки ніколи не рушають в одному кадрі.
import math, numpy as np
from br3_handlib import *
mj = lambda u: u * u * u * (10 + u * (6 * u - 15))      # плавний хід без ривка

def rod_frame(z, x):   # рамка: вісь Z уздовж z, вісь X якнайближче до x
    z = unit(z); x = unit(np.asarray(x, float) - z * (z @ np.asarray(x, float))); return np.stack([x, np.cross(z, x), z], 1)
def hand_frame(y, z):   # кисть: Y — до пальців, Z — тил
    y = unit(y); z = unit(np.asarray(z, float) - y * (y @ np.asarray(z, float))); return np.stack([np.cross(y, z), y, z], 1)

def more(H, C, Q, std, sin):
    """C — словник рухів, Q — хвати, std — «обидві руки на зброї» з build(), sin — цілі періоди."""
    W, p, G0 = Q.W, Q.p, H.G0; tf, at, euler, seg, fkeys, track, spring, imp, gT, gT0, mirF, inv, Clip = H.tf, H.at, H.euler, H.seg, H.fkeys, H.track, H.spring, H.imp, H.gT, H.gT0, H.mirF, H.inv, H.Clip
    grp, GP_, HW_, GW = p['grip'], p['guard'], W['grip'], W['guard']; OPEN, RELX, FLAT = H.OPEN, H.RELX, H.FLAT; N = None
    FIST = np.array([66, 0, 80, 50, 70, 0, 84, 52, 72, -1, 84, 52, 74, -4, 82, 50, -6, 26, -12, 34, 44], float)
    rel = lambda pos, y, z: tf(hand_frame(y, z), np.array(pos, float))                                       # зап'ясток, напрям пальців, напрям тилу
    BELT_R = rel((165, 150, -430), (-.25, .35, -.9), (.75, -.5, -.3)); BELT_L = rel((165, 170, -430), (-.30, .35, -.9), (.75, -.5, -.3))
    SLING = np.array([205, 140, -515, 12, -62, 28.])
    MIDL = rel((165, 262, -300), (-.30, .80, .25), (.80, .20, .30)); MIDR = rel((190, 250, -300), (-.40, .75, .15), (.75, .25, .50))      # нейтральний скрут: через нього кисть переходить між долонею вгору й долонею вниз
    def item(c, nm, M, a, b): X = np.array(M, float); t = np.arange(c.n); X[(t < a) | (t >= b)] = np.nan; c.G['p_' + nm] = X

    # ---- граната: 0–8 дістав і висмикнув чеку, 8 — тримає (цей кадр гра може розтягнути), 8–18 замах і кидок (відпускає на 12), далі рука вертається на руків'я
    n = 32; HANG = np.array([-52, 300, -262, 34, 2, -20.]); q = spring(track([(0, G0), (1, G0 + (0, 0, -3, 0, -1, 0)), (5, HANG), (9, HANG + (8, 6, 12, 2, 3, 2)), (12, HANG + (-26, -16, -26, 5, -5, -6)), (16, HANG + (-6, 0, -4, 1, 0, 0)), (20, HANG), (28, G0), (n, G0)], n), 31, .62, imp=[imp(7.4, -120, 0, 40, 12, 2, -10), imp(27, 0, -40, 0, 0, 3, -4)]); G = gT0(q)
    READY = rel((150, 262, -112), (-.38, .30, .87), (.60, -.55, .45)); PIN = rel((92, 300, -128), (-.50, .30, .80), (.55, -.60, .50)); BACK = rel((262, 20, 60), (-.1, -.35, .93), (.35, -.90, -.1)); REL = rel((78, 452, 66), (-.12, .80, .58), (.10, -.60, .80)); FOL = rel((-24, 470, -150), (-.35, .72, -.60), (.10, .66, .74)); DOWN = rel((60, 360, -330), (-.30, .75, -.55), (.35, .60, .70))
    WR = seg([(0, 'g', HW_), (1, 'g', HW_), (3.8, N, BELT_R, (30, 0, 0)), (4.6, N, BELT_R), (7, N, PIN, (30, 10, 0)), (8, N, READY), (8.6, N, READY), (10.2, N, BACK, (0, 0, 30)), (12, N, REL, (-10, 0, 70), 1.5), (14.5, N, FOL), (18, N, DOWN), (25.5, 'g', HW_, (30, -10, -20))], {'g': G}, n); FR = fkeys([(0, grp), (1, grp), (3, OPEN), (4.6, p['gren']), (11.6, p['gren']), (12.8, OPEN, -20), (16, RELX), (21, OPEN), (26, grp)], n); WR = H.clear(WR, FR, G, R=True)
    c = std(Clip('throw', n, ev=[('take', 4), ('pin', 7), ('throw', 12), ('grab', 25)]), G, WR=WR, FR_=FR); go = inv(W['gren']); X = WR @ go; b0 = X[12].copy(); v = np.array([-300., 9500., 3400.])
    for i in range(12, n): t = (i - 12) / H.FPS; X[i] = tf(euler(0, -520 * t, 200 * t) @ b0[:3, :3], b0[:3, 3] + v * t + np.array([0, 0, -4900.]) * t * t)
    item(c, 'gren', X, 5, 22); Y = X.copy(); y0 = X[7].copy()
    for i in range(8, n): t = (i - 7) / H.FPS; Y[i] = tf(euler(300 * t, 200 * t, 0) @ y0[:3, :3], y0[:3, 3] + np.array([-700, 40, -850.]) * t + np.array([0, 0, -4900.]) * t * t)      # чека з кільцем падає вниз ліворуч
    item(c, 'pin', Y, 5, 14)

    # ---- бинт: зброя на ремені, ліве передпліччя навскіс перед очима, права тричі веде моток через верх; натяг, відірвав, притиснув долонею
    n = 90; gk = [(0, G0), (2, G0 + (0, 0, 5, 0, 1, 0)), (12, SLING), (76, SLING), (87, G0), (n, G0)]; q = spring(track(gk, n), 28, .66, imp=[imp(86, 0, -30, 40, 0, 6, -6)]); G = gT0(q); Gm = mirF(G); t = np.arange(n, dtype=float)
    SHB = track([(0, H.SHO['L']), (4, H.SHO['L']), (18, (205, -30, -225)), (76, (205, -30, -225)), (86, H.SHO['L']), (n, H.SHO['L'])], n); POB = track([(0, H.POLE['L']), (4, H.POLE['L']), (18, (.8, .1, -.6)), (76, (.8, .1, -.6)), (86, H.POLE['L']), (n, H.POLE['L'])], n)
    st = ((27, 34), (39, 46), (51, 58)); wl = np.array([-20, 432, -84.]); yf, zf = np.array([-.72, .52, .40]), np.array([.10, -.62, .78]); br = lambda dx=0, dy=0, dz=0, a=0: tf(euler(0, 0, a) @ hand_frame(yf, zf), wl + np.array([dx, dy, dz], float))      # кулак, тил — до очей і вгору
    WL = seg([(0, 'g', GW), (3, 'g', GW), (9.5, N, MIDL, (20, 0, 0)), (17, N, br(), (10, 0, -10)), (26, N, br(0, 0, -3, 5))] + [k for i, (a_, b_) in enumerate(st) for k in ((b_ - 1, N, br(3, -5, 7, -8)), (b_ + 4, N, br(0, 0, -4, 6)))] + [(63, N, br(-9, 6, -9, 4)), (66.5, N, br(2, 0, 3)), (70.5, N, br(0, 0, 0)), (72, N, br(2, -4, -7)), (76, N, br()), (81.5, N, MIDL), (88, 'g', GW, (20, 0, -20))], {'g': Gm}, n); FL = fkeys([(0, GP_), (3, GP_), (9, RELX), (18, FIST), (60, FIST), (63, FIST + 3), (74, FIST), (80, OPEN), (88, GP_)], n); WL = H.clear(WL, FL, Gm)
    ML = H.ik(WL, 'L', sho=SHB, pole=POB, see=.4)[0]; AF = ML[:, 1].copy(); AF[:, :3, 3] = WL[:, :3, 3]; AF = mirF(AF); RW = W['roll']      # рамка передпліччя від зап'ястка, справжній простір
    def orbit(i, th, s_, r=92., AF=AF):   # моток на відстані r від осі передпліччя: th 0 — ближній бік, 90 — верх, 180 — дальній; s_ — мм від зап'ястка до ліктя
        i = int(min(max(i, 0), n - 1)); ay = AF[i, :3, 1]; o_ = AF[i, :3, 3] - ay * s_; near = np.array([.25, -1, -.1]); near = unit(near - ay * (near @ ay)); up = np.cross(near, ay); up = up if up[2] > 0 else -up; a = math.radians(th); c_ = o_ + (math.cos(a) * near + math.sin(a) * up) * r
        el = np.array([300., 90, -330]) - c_; el = unit(el - ay * (el @ ay)); a2 = math.radians(.38 * (th - 60)); el = math.cos(a2) * el + math.sin(a2) * np.cross(ay, el) * (1 if np.cross(near, ay)[2] < 0 else -1); return tf(rod_frame(-ay, np.cross(el, ay)), c_)      # el — звідки приходить права
    uu = np.zeros(n); TH = np.full(n, -28.); k0 = 0
    for a_, b_ in st: TH += (152 + 28) * mj(np.clip((t - a_) / (b_ - a_), 0, 1)) - (152 + 28) * mj(np.clip((t - b_ - .4) / 4.6, 0, 1)) * (b_ < 58)
    SS = 104 + 58 * np.clip((t - 27) / 33, 0, 1); LFT = sum(np.sin(math.pi * np.clip((t - b_ - .4) / 4.6, 0, 1)) for _, b_ in st) * 16; path = np.stack([orbit(i, TH[i], SS[i], 92 + LFT[i]) for i in range(n)]) @ RW; PULL = tf(np.eye(3), (62, -30, 66)) @ orbit(62, 70, 160, 104) @ RW
    cu = lambda th, r=0.: orbit(70, th, 132, r) @ W['cuff']; PRESS = cu(58, 10); PRS2 = cu(58, 3)
    CF = p['cuff'].copy(); CF[12:16] = [30, -4, 34, 16]
    WR = seg([(0, 'g', HW_), (6, 'g', HW_), (13, N, BELT_R, (20, 0, 0)), (15.5, N, BELT_R), (20, N, MIDR), (25.5, N, path[25], (20, -20, 0)), (27, N, path[27])], {'g': G}, n); m = (t >= 27) & (t <= 59); WR[m] = path[m]
    WR2 = seg([(59, N, path[59]), (63, N, PULL), (65, N, PULL), (70, N, PRESS, (10, -20, 40)), (72, N, PRS2), (75.5, N, cu(50, 5)), (79.5, N, MIDR), (84.5, 'g', HW_, (20, -10, 0))], {'g': G}, n); WR[t > 59] = WR2[t > 59]
    FR = fkeys([(0, grp), (6, grp), (11, OPEN), (15, p['roll']), (65, p['roll']), (67.5, OPEN), (71.5, CF), (75.5, CF), (79, OPEN), (84.5, grp)], n)
    c = std(Clip('bandage', n, ev=[('take', 14), ('wrap', 30), ('wrap', 42), ('wrap', 54), ('tear', 63), ('grab', 84)]), G, WL=WL, FL=FL, WR=WR, FR_=FR); c.arm('L', WL, FL, sho=SHB, pole=POB, see=.4); RL = WR @ inv(RW); b0 = RL[65].copy()
    for i in range(66, n): u = (i - 65) / H.FPS; RL[i] = tf(euler(0, 500 * u, 0) @ b0[:3, :3], b0[:3, 3] + np.array([420, 300, 250.]) * u + np.array([0, 0, -4900.]) * u * u)      # решту мотка відкинув
    item(c, 'roll', RL, 15, 80)
    for k, (a_, b_) in enumerate(st): item(c, 'wrap%d' % (k + 1), AF, b_ - 2, n)
    TL = np.tile(np.eye(4), (n, 1, 1))
    for i in range(28, 63):   # хвіст бинта: від рукава до мотка
        ay = AF[i, :3, 1]; b = RL[i, :3, 3]; s1 = min(max(-float((b - AF[i, :3, 3]) @ ay), 100), 165); o_ = AF[i, :3, 3] - ay * s1; e = b - o_; e -= ay * (e @ ay); L = np.linalg.norm(e); e /= L; sd = np.cross(ay, e); sd *= -1 if np.cross(np.array([.25, -1, -.1]), ay)[2] > 0 else 1; cs = min(.98, 52 / max(L, 53)); a_ = o_ + (e * cs - sd * math.sqrt(1 - cs * cs)) * 52; b_ = b - sd * 22; d_ = b_ - a_; TL[i] = tf(np.stack([ay, d_, np.cross(ay, unit(d_))], 1), a_)
    item(c, 'tail', TL, 28, 63)

    # ---- аптечка: ліва тримає сумку за бік, права відкриває клапан, дістає шприц — зняла ковпачок — укол у ліве передпліччя; потім пакет: надірвала й притиснула до себе; сумку сховав
    n = 180; q = spring(track([(0, G0), (2, G0 + (0, 0, 5, 0, 1, 0)), (12, SLING), (149, SLING), (161, G0), (n, G0)], n), 28, .66, imp=[imp(167, 0, -30, 40, 0, 6, -6)]); G = gT0(q); Gm = mirF(G); PO, PN, RO = W['pouch'], W['pen'], W['roll']
    SHK = track([(0, H.SHO['L']), (6, H.SHO['L']), (24, (205, -30, -225)), (124, (205, -30, -225)), (140, H.SHO['L']), (n, H.SHO['L'])], n); POK = track([(0, H.POLE['L']), (6, H.POLE['L']), (24, (.85, .1, -.55)), (124, (.85, .1, -.55)), (140, H.POLE['L']), (n, H.POLE['L'])], n)
    kit = lambda dx=0, dy=0, dz=0, yaw=0, pit=0, rol=0: at((2 + dx, 418 + dy, -112 + dz), euler(-14 + yaw, -24 + pit, 7 + rol)); kw = lambda *a: kit(*a) @ PO      # сумка (дзеркальний простір): верх нахилено до очей
    WL = seg([(0, 'g', GW), (3, 'g', GW), (9, N, MIDL), (14, N, BELT_L, (10, 0, 0)), (17, N, BELT_L), (28, N, kw(), (30, 0, -10)), (31, N, kw(0, 2, 4)), (36.5, N, kw(-1, 0, 2, 2, 1)), (39, N, kw(2, -2, -5, -2, -2)), (44, N, kw(0, 0, -4, 1, 1)), (48, N, kw(3, 0, 5, -2, -1)), (58, N, kw(-4, 0, 0, 3)), (65.5, N, kw(-6, 0, 3, 3, 0, 2)), (68, N, kw(-3, 4, -9, 2, -1, -3)), (73, N, kw(-6, 0, 0, 3)), (83, N, kw(-5, 0, 2, 2)), (92, N, kw(0, 0, 0)), (96, N, kw(-1, 0, -6, 2, 1)), (100, N, kw(3, 0, 5, -2, -1)), (105, N, kw(2, -6, -2, -5, 3)), (107.5, N, kw(-10, 4, 3, 7, -2)), (113, N, kw()), (118, N, kw(0, 3, 6, 0, -4)), (121, N, kw(1, -4, -7, 3, 5)), (125, N, kw(0, 0, 1)), (137, N, BELT_L, (20, 0, 0)), (142, N, BELT_L), (152, N, MIDL), (166.5, 'g', GW, (20, 0, -20))], {'g': Gm}, n)
    FL = fkeys([(0, GP_), (3, GP_), (9, OPEN), (16, p['pouch']), (138, p['pouch']), (143, OPEN), (152, RELX), (160, OPEN), (168, GP_)], n); WL = H.clear(WL, FL, Gm)
    ML = H.ik(WL, 'L', sho=SHK, pole=POK, see=.4)[0]; AK = ML[:, 1].copy(); AK[:, :3, 3] = WL[:, :3, 3]; AK = mirF(AK); KT = mirF(WL @ inv(PO)); onk = lambda i, x, y, z, R=np.eye(3): KT[i] @ tf(R, (x, y, z))      # точка на сумці (справжній простір, x праворуч)
    DIP = lambda i, dz=0., x=30.: tf(np.eye(3), KT[i][:3, :3] @ np.array([x, 4, 74.]) + KT[i][:3, 3]) @ rel((52, -62, 96 + dz), (-.34, .52, -.78), (.40, .76, .50))      # пучка пальців над отвором
    LFP = tf(np.eye(3), KT[36][:3, :3] @ np.array([40, -34, 62.]) + KT[36][:3, 3]) @ rel((74, -70, -4), (-.70, .60, .38), (.42, .10, .90))
    shp = lambda x, y, z, yaw, pit, rol: at((x, y, z), euler(yaw, pit, rol)); PENS = shp(118, 385, -40, 24, -22, 34) @ PN; PENT = shp(112, 380, -36, 26, -26, 28) @ PN      # шприц перед очима; великий палець зриває ковпачок
    def stab(i, r): F = orbit(i, 62, 118, r, AK); z = unit(F[:3, 3] - (AK[i, :3, 3] - AK[i, :3, 1] * 118)); el = np.array([330., 60, -300]) - F[:3, 3]; return tf(rod_frame(z, np.cross(z, unit(el - z * (el @ z)))), F[:3, 3]) @ PN
    PADS = shp(120, 380, -62, 30, -14, 40) @ RO; PADT = shp(142, 372, -52, 44, -18, 52) @ RO; CHR = rel((60, 178, -262), (-.88, -.05, .20), (.05, .95, .30)); CHR2 = tf(np.eye(3), (0, -9, 4)) @ CHR
    WR = seg([(0, 'g', HW_), (6, 'g', HW_), (18, N, MIDR), (31, N, tf(np.eye(3), (46, -26, -6)) @ LFP, (20, 0, 10)), (34, N, LFP), (38, N, tf(np.eye(3), (4, 34, 62)) @ LFP, (0, -16, 14)), (42.5, N, DIP(42, 2), (4, -8, 8)), (44, N, DIP(44, -9)), (52, N, PENS, (22, -10, 26)), (55.5, N, PENT), (57.5, N, PENS), (62, N, stab(62, 146), (0, -20, 30)), (65.6, N, stab(65, 71), None, 1.6), (68, N, stab(68, 68)), (76, N, stab(76, 70)), (80, N, stab(80, 128)), (84, N, tf(np.eye(3), (70, -20, 26)) @ stab(80, 128)), (92.5, N, DIP(92, 4, 6), (10, 0, 30)), (95, N, DIP(95, -10, 6)), (103, N, PADS, (20, -10, 24)), (106, N, PADT, None, 1.5), (109, N, PADS), (118, N, CHR, (40, 20, -10)), (120.5, N, CHR2), (125, N, CHR), (129, N, CHR2), (134, N, CHR), (141, N, MIDR, (20, 10, 0)), (149, 'g', HW_, (10, 0, 0))], {'g': G}, n)
    PIN_ = OPEN + (0, 0, 14, 10, 6, 0, 18, 12, 14, 0, 22, 16, 18, 0, 24, 16, 0, 10, -6, 14, 18); FR = fkeys([(0, grp), (6, grp), (16, RELX), (30, OPEN), (34.5, PIN_), (38, PIN_), (41, OPEN), (43, OPEN), (46.5, p['pen']), (53, p['pen']), (55, p['pen'] + np.r_[np.zeros(16), 0, -14, 0, -20, -26]), (57.5, p['pen']), (81, p['pen']), (84, OPEN), (93, OPEN), (97, p['roll']), (111, p['roll']), (118, p['cuff'] * .6), (134, p['cuff'] * .6), (139, RELX), (144, OPEN), (150, grp)], n)
    c = std(Clip('medkit', n, ev=[('take', 16), ('open', 37), ('take', 45), ('cap', 55), ('stab', 66), ('drop', 83), ('take', 96), ('tear', 106), ('press', 119), ('press', 129), ('stow', 138), ('grab', 150), ('grab', 166)]), G, WL=WL, FL=FL, WR=WR, FR_=FR); c.arm('L', WL, FL, sho=SHK, pole=POK, see=.4); hi = lambda lo, up: track([(0, lo), (36, lo), (42, up), (47, up), (52, lo), (86, lo), (92, up), (97, up), (103, lo), (n, lo)], n)      # лікоть угору-вбік, коли рука заходить у сумку згори
    c.arm('R', WR, FR, sho=hi(H.SHO['R'], (235, 30, 10)), pole=hi(H.POLE['R'], (1, .05, .25))); item(c, 'kit', KT, 15, 142)
    fo = track([(0, 0), (34, 0), (38, 118), (40, 108), (43, 112), (113, 112), (118, 0), (n, 0)], n)[:, 0]; hg = np.array([0, 26, 76.]); FP = np.stack([KT[i] @ at(hg, H.rx(-math.radians(fo[i])), hg) for i in range(n)]); item(c, 'flap', FP, 15, 142)
    def toss(X, i0, v, w): b0 = X[i0].copy(); [X.__setitem__(i, tf(euler(w[0] * u, w[1] * u, w[2] * u) @ b0[:3, :3], b0[:3, 3] + np.array(v, float) * u + np.array([0, 0, -4900.]) * u * u)) for i in range(i0 + 1, n) for u in ((i - i0) / H.FPS,)]; return X
    XP = WR @ inv(PN); item(c, 'pencap', toss(XP.copy(), 55, (-260, 120, 700), (300, 500, 0)), 45, 70); item(c, 'pen', toss(XP.copy(), 83, (420, 120, 200), (0, 400, 90)), 45, 98); item(c, 'pad', WR @ inv(RO), 96, 146); item(c, 'scrap', toss(WR @ inv(RO), 106, (520, 60, 500), (200, 300, 100)), 96, 125)

    # ---- напій: права тримає опущену зброю, ліва підносить бляшанку (рот — над лінзою), два ковтки, кинув
    n = 90; LOWG = np.array([150, 262, -262, 16, -26, 16.]); q = spring(track([(0, G0), (2, G0 + (0, 0, 4, 0, 1, 0)), (12, LOWG), (36, LOWG + (0, 0, 4, 0, 1, 0)), (56, LOWG + (0, 0, -3, 0, -1, 0)), (76, LOWG), (87, G0), (n, G0)], n), 27, .64); G = gT0(q); Gm = mirF(G)
    BG = tf(np.eye(3), (0, 0, -21)) @ W['bottle']; can = lambda x, y, z, a, b, r=0: at((x, y, z), euler(a, b, r)) @ BG
    WL = seg([(0, 'g', GW), (3, 'g', GW), (13, N, BELT_L, (30, 0, 0)), (17, N, BELT_L), (27, N, can(70, 345, -120, -18, -4), (20, 0, -10)), (31, N, can(72, 348, -128, -18, -10)), (34, N, can(66, 338, -112, -18, 4)), (43, N, can(26, 185, 96, -12, 52), (0, 30, 0)), (50, N, can(24, 178, 112, -12, 74)), (54, N, can(25, 182, 104, -12, 62)), (60, N, can(23, 174, 116, -12, 84)), (69, N, can(110, 330, -60, -40, 10), (0, 40, 0)), (73, N, can(230, 380, -160, -70, -20), None, 1.4), (77, N, can(235, 330, -330, -60, -50)), (87.5, 'g', GW, (20, 10, -30))], {'g': Gm}, n)
    FL = fkeys([(0, GP_), (3, GP_), (9, OPEN), (17, p['bottle']), (71.5, p['bottle']), (74, OPEN), (80, RELX), (88, GP_, 14)], n); WL = H.clear(WL, FL, Gm); c = std(Clip('drink', n, ev=[('take', 15), ('open', 33), ('gulp', 49), ('gulp', 59), ('toss', 72), ('grab', 87)]), G, WL=WL, FL=FL); X = mirF(WL @ inv(BG)); b0 = X[72].copy()
    for i in range(72, n): t = (i - 72) / H.FPS; X[i] = tf(euler(0, -300 * t, 400 * t) @ b0[:3, :3], b0[:3, 3] + np.array([-2300, 900, 900.]) * t + np.array([0, 0, -4900.]) * t * t)
    item(c, 'can', X, 16, 88)

    # ---- двері: ліва долоня штовхає, зброя притиснута; удар передається в плече
    n = 20; TUCK = G0 + (26, -26, -24, 5, 5, 6); q = spring(track([(0, G0), (1, G0), (5, TUCK), (10, TUCK + (0, 10, 2, 0, -1, 0)), (18, G0), (n, G0)], n), 30, .62, imp=[imp(6, 10, -120, 12, 3, 4, 4)]); G = gT0(q); Gm = mirF(G); D = lambda y, x=78, z=-96: at((x, y, z), euler(0, 0, -6)) @ W['door']
    WL = seg([(0, 'g', GW), (1.5, 'g', GW), (6, N, D(520), (26, -30, 0), 1.2), (7, N, D(528)), (11.5, N, D(585, 92, -92)), (18.5, 'g', GW, (36, -20, -16))], {'g': Gm}, n); FL = fkeys([(0, GP_), (1.5, GP_), (5, OPEN), (6.4, p['door']), (11, p['door']), (14, OPEN), (19, GP_)], n); WL = H.clear(WL, FL, Gm); c = std(Clip('door', n, ev=[('push', 6), ('grab', 18)]), G, WL=WL, FL=FL)
    LF = seg([(0, N, at((78, 700, -96), euler(0, 0, -6))), (6, N, at((78, 520, -96), euler(0, 0, -6)), None, .6), (7, N, at((78, 528, -96), euler(0, 0, -6))), (11.5, N, at((92, 585, -92), euler(8, 0, -6))), (20, N, at((330, 760, -92), euler(74, 0, -6)))], {}, n); item(c, 'leaf', mirF(LF), 0, n)      # полотно — лише для перевірки

    # ---- перелаз (18) і вікно (23): ліва долоня лягає на край і лишається на ньому, поки тіло йде вгору й уперед; зброя вгору праворуч
    for nm, n, zs in (('vault', 18, -232), ('climb', 23, -214)):      # край — у нижній лівій частині кадру; гра може підсунути справжній край (зсув кисті за рамкою ledge)
        k = n / 18.; UPG = np.array([152, 246, -196, 10, 30, 20.]); q = spring(track([(0, G0), (1, G0), (5 * k, UPG), (11 * k, UPG + (6, 10, -22, 0, -10, 6)), (15.5 * k, G0 + (0, 0, -8, 0, -2, 0)), (n, G0)], n), 30, .60, imp=[imp(3, 0, -60, -120, 0, -10, 6), imp(13 * k, 0, 40, -260, 0, -14, 0)]); G = gT0(q); Gm = mirF(G)
        EDG = [(0, N, at((86, 700, zs + 34), euler(-12, 4, 0))), (4.4 * k, N, at((86, 512, zs), euler(-12, 4, 0)), None, .85), (6 * k, N, at((88, 478, zs - 16), euler(-12, 4, 0))), (9 * k, N, at((108, 300, zs - 150), euler(-12, 2, 0)), None, 1.2), (11 * k, N, at((128, 90, zs - 300), euler(-12, 0, 0)), None, .8)]; LG = seg(EDG + [(n, N, at((150, -700, zs - 420), euler(-12, 0, 0)))], {}, n)
        WL = seg([(0, 'g', GW), (1, 'g', GW), (4.4 * k, 'e', W['sill'], (24, 0, 46), 1.15), (10.6 * k, 'e', W['sill']), (12.6 * k, N, MIDL), (16.8 * k, 'g', GW, (20, 10, -10))], {'g': Gm, 'e': LG}, n); FL = fkeys([(0, GP_), (1, GP_), (3.2 * k, OPEN), (4.8 * k, p['sill']), (10.5 * k, p['sill']), (12.6 * k, RELX), (17.2 * k, GP_, 12)], n); WL = H.clear(WL, FL, Gm)
        c = std(Clip(nm, n, ev=[('plant', round(4.6 * k)), ('land', round(14 * k)), ('grab', round(17 * k))]), G, WL=WL, FL=FL); item(c, 'ledge', mirF(LG), 0, n)      # підвіконня — лише для перевірки

    # ---- парашут: руки на стропах, повільне гойдання, пальці перехоплюють; зброя на ремені
    n = 96; G = np.tile(gT0(np.array([SLING]))[0], (n, 1, 1)); s1, s2 = sin(n, 1), sin(n, 2, .7)
    def riser(sd, ph): d = np.stack([4 * sin(n, 1, ph), 5 * sin(n, 2, ph + 1), 9 * sin(n, 1, ph + .4) + 2 * sin(n, 3, ph)], 1); return np.stack([at(np.array([196, 318, 96]) + v, euler(-16 + .5 * a, 10 + .6 * a, -8 + .8 * a)) @ W['strap'] for v, a in zip(d, d[:, 2])])
    sq = np.exp(-((np.arange(n) - 30) / 5.) ** 2)[:, None] * np.array([1.5, 0, 4, 3] * 4 + [0] * 5); sq2 = np.exp(-((np.arange(n) - 74) / 5.) ** 2)[:, None] * np.array([1.5, 0, 4, 3] * 4 + [0] * 5); WR, WL = riser('R', .3), riser('L', 2.1); up = dict(pole=(1, -.35, -.55), sho=(195, -30, -30), see=0.); c = Clip('chute', n, True); c.parts(G); c.arm('R', WR, p['strap'] + sq, **up); c.arm('L', WL, p['strap'] + sq2, **up); C['chute'] = c; item(c, 'riser_r', WR @ inv(W['strap']), 0, n); item(c, 'riser_l', mirF(WL @ inv(W['strap'])), 0, n)

    # ---- підняти річ: ліва коротко вниз-уперед і до підсумка
    n = 14; q = spring(track([(0, G0), (4, G0 + (16, -10, -20, -4, 4, 5)), (12, G0), (n, G0)], n), 30, .6); G = gT0(q); Gm = mirF(G); GR = rel((62, 470, -330), (-.25, .62, -.74), (.30, .72, .62))
    WL = seg([(0, 'g', GW), (.6, 'g', GW), (4.4, N, GR, (30, 0, 0), 1.2), (5.6, N, tf(np.eye(3), (0, -8, 10)) @ GR), (8.6, N, rel((140, 260, -330), (-.4, .4, -.8), (.7, .3, .6))), (13, 'g', GW, (30, 0, -20))], {'g': Gm}, n); FL = fkeys([(0, GP_), (3, OPEN), (4.6, OPEN), (5.8, FIST * .7), (8.6, FIST * .7), (10.5, OPEN), (13.4, GP_)], n); WL = H.clear(WL, FL, Gm); std(Clip('pick', n, ev=[('take', 5), ('grab', 13)]), G, WL=WL, FL=FL)
    return C
