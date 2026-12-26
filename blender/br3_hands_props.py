# br3_hands_props.py — прості речі в руках (br3): граната, бинт, аптечка, шприц, пакет, бляшанка, лямки парашута; для перевірки ще двері й підвіконня.
# Окремо не запускається: беруть br3_hands_view.py (смуги кадрів) і br3_hands_anim.py (етап glb). Простір речі — той самий, у якому розв'язано хвати (міліметри, вісь Z угору).
# Усе своє, без літер, знаків і чужих марок. items() повертає {назва: [(вершини, трикутники, колір, жорсткість, метал)]}.
import math, numpy as np

def lathe(pr, n=24, cap=True):   # профіль [(r, z)] знизу вгору -> тіло обертання
    pr = np.array(pr, float); a = np.arange(n) / n * 2 * math.pi; V = np.stack([np.outer(pr[:, 0], np.cos(a)), np.outer(pr[:, 0], np.sin(a)), np.repeat(pr[:, 1:], n, 1)], -1).reshape(-1, 3); T = []
    for i in range(len(pr) - 1):
        for j in range(n): p, q = i * n + j, i * n + (j + 1) % n; T += [(p, q, q + n), (p, q + n, p + n)]
    if cap:
        for i, up in ((0, 0), (len(pr) - 1, 1)): c = len(V); V = np.r_[V, [[0, 0, pr[i, 1]]]]; T += [((c, i * n + j, i * n + (j + 1) % n) if up else (c, i * n + (j + 1) % n, i * n + j)) for j in range(n)]
    return V, np.array(T)
def sweep(P, w, h, n=12, sq=.6, side=(1, 0, 0)):   # стрічка вздовж ламаної P: ширина w і товщина h у кожній точці, переріз — закруглений прямокутник
    P = np.array(P, float); m = len(P); w = np.zeros(m) + w; h = np.zeros(m) + h; t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; s = np.array(side, float); s = s - t * (t @ s)[:, None]; s /= np.linalg.norm(s, axis=1)[:, None]; u = np.cross(t, s); a = np.arange(n) / n * 2 * math.pi; e = lambda v: np.sign(v) * np.abs(v) ** sq
    V = (P[:, None] + s[:, None] * (e(np.cos(a))[None, :, None] * w[:, None, None] / 2) + u[:, None] * (e(np.sin(a))[None, :, None] * h[:, None, None] / 2)).reshape(-1, 3); T = []
    for i in range(m - 1):
        for j in range(n): p, q = i * n + j, i * n + (j + 1) % n; T += [(p, q, q + n), (p, q + n, p + n)]
    for i, up in ((0, 0), (m - 1, 1)): c = len(V); V = np.r_[V, P[i:i + 1]]; T += [((c, i * n + j, i * n + (j + 1) % n) if up else (c, i * n + (j + 1) % n, i * n + j)) for j in range(n)]
    return V, np.array(T)
def box(c, s): c, s = np.array(c, float), np.array(s, float) / 2; V = c + s * np.array([(x, y, z) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)], float); return V, np.array([(0, 2, 1), (1, 2, 3), (4, 5, 6), (5, 7, 6), (0, 1, 4), (1, 5, 4), (2, 6, 3), (3, 6, 7), (0, 4, 2), (2, 4, 6), (1, 3, 5), (3, 7, 5)])
def ring(R, r, c, ax='y', n=20, m=8):
    a, b = np.meshgrid(np.arange(n) / n * 2 * math.pi, np.arange(m) / m * 2 * math.pi, indexing='ij'); q = np.stack([(R + r * np.cos(b)) * np.cos(a), r * np.sin(b), (R + r * np.cos(b)) * np.sin(a)], -1).reshape(-1, 3); q = q if ax == 'y' else q[:, [1, 0, 2]]; T = []
    for i in range(n):
        for j in range(m): p, q_, r_, s_ = i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m; T += [(p, s_, r_), (p, r_, q_)] if ax == 'y' else [(p, r_, s_), (p, q_, r_)]
    return q + np.array(c, float), np.array(T)
def items(check=False):
    OL, DK, ST, BN, WH = (.075, .082, .045), (.018, .019, .020), (.30, .30, .29), (.44, .41, .34), (.50, .48, .43); o = {}
    # граната: тіло r 29 під хват, шийка, запал, важіль уздовж тіла, кільце з чекою
    body = [(9, -44), (20, -42.5), (26, -38), (28.6, -30), (29, -16), (29, 12), (28, 22), (24, 32), (17, 39.5), (12.5, 42)]; o['gren'] = [(*lathe(body, 28), OL, .55, 0), (*lathe([(29.25, -5), (29.45, -4.4), (29.45, 4.4), (29.25, 5)], 28, False), (.33, .27, .05), .6, 0), (*lathe([(11.5, 41), (11.5, 46), (13.5, 47), (13.5, 56), (10, 60), (5, 61)], 18), ST, .38, 1), (*sweep([(-4, 0, 63), (4, 0, 63.5), (14, 0, 61), (23, 0, 52), (29, 0, 38), (32.2, 0, 18), (32.6, 0, -8), (31, 0, -22)], (10, 11, 12, 12, 12, 12, 11, 9), 1.8, 8, .5, (0, 1, 0)), (.10, .105, .07), .42, 1)]
    o['pin'] = [(*ring(13, 1.1, (-13, 0, 53 - 13.5), 'x'), ST, .3, 1), (*sweep([(-14, 0, 52.5), (12, 0, 52.5)], 2.2, 2.2, 6, .8, (0, 1, 0)), ST, .3, 1)]
    # моток бинта r 24 із витками на торцях; пакет — той самий хват, обгортка
    rl = [(4, -27), (4.2, -27.6)] + [(4.5 + k * 1.95 + d, -27.6 - .7 * (1 - d / 1.2)) for k in range(10) for d in (0, 1.2)] + [(23.6, -27), (24, -26)] ; o['roll'] = [(*lathe(rl + [(24, 26), (23.6, 27)] + [(24 - (r - 4 + .0) - .0, -z) for r, z in rl[2:-2]] + [(4, 27)], 26), BN, .93, 0)]
    o['pad'] = [(*lathe([(6, -29), (20, -28), (23.5, -24), (24, -20), (24, 20), (23.5, 24), (20, 28), (6, 29)], 20), (.17, .15, .085), .7, 0), (*lathe([(24.3, -7), (24.5, -6.5), (24.5, 6.5), (24.3, 7)], 20, False), (.45, .43, .36), .6, 0)]
    # обмотка на рукаві: рамка — передпліччя від зап'ястка (вісь Y), радіус знято з самого рукава, три перекриті витки
    import br3_hands_anim as HA; d = np.load(HA.P('arms.npz')); q = d['V'][np.unique(d['T'][d['G'] == 2])].astype(float); n = 34; a = np.arange(n) / n * 2 * math.pi
    def rad_(y): m = np.abs(q[:, 1] - y) < 13; v = q[m][:, [0, 2]]; c = np.stack([np.cos(a), np.sin(a)], 1); h = (v @ c.T).max(0); return np.minimum(h, np.roll(h, 1) * .5 + np.roll(h, -1) * .5 + 1) + 3.6      # опорна функція — тканина стягнута
    for k in range(3):
        V, T = [], []; y0 = -110 - 25 * k
        for dy, dr in ((17, -5), (15, .4), (5, 1.2), (-6, .9), (-15, .8), (-18, -4)): y = y0 + dy; r = rad_(y) * .965 + dr + 1.5 * k * (dy > 0) + .6 * np.sin(3 * a + k * 2); V += [(-r[i] * math.cos(t), y + 6 * math.sin(t + k * 2.1), r[i] * math.sin(t)) for i, t in enumerate(a)]
        for i in range(5):
            for j in range(n): p, r_ = i * n + j, i * n + (j + 1) % n; T += [(p, r_, r_ + n), (p, r_ + n, p + n)]
        o['wrap%d' % (k + 1)] = [(np.array(V, float), np.array(T)[:, ::-1] if False else np.array(T), BN, .93, 0)]
    o['tail'] = [(*sweep([(0, 0, 0), (0, .25, 0), (0, .5, 0), (0, .75, 0), (0, 1, 0)], (46, 43, 41, 43, 46), 1.0, 6, .5), BN, .93, 0)]      # довжина 1 мм — розтягує матриця
    # аптечка: м'яка сумка 152×56×150 під хват за бік (x праворуч — у бік від лівої долоні), клапан окремо, з отвору визирають шприци й пакети
    KG, ORG, PK = (.056, .055, .034), (.42, .12, .05), (.45, .43, .36); cx = 46; z = [-76, -74, -66, -40, 0, 40, 66, 74, 70, 40]; kw = [128, 142, 150, 154, 155, 154, 151, 148, 138, 134]; kh = [36, 46, 53, 57, 58, 57, 55, 53, 44, 40]; o['kit'] = [(*sweep([(cx, 0, v) for v in z], kw, kh, 28, .42), KG, .92, 0)]
    WB = (.021, .021, .015); g_ = lambda x: -30.2 + 1.6 * (abs(x) / 62) ** 3      # стропи MOLLE: три ряди, прострочені поперечками; кант по передньому ребру й бік-ручка — без них сумка була сірою подушкою
    o['kit'] += [(*sweep([(cx - 77, -10, v), (cx - 71, -23, v), (cx - 52, g_(52), v), (cx - 20, g_(20), v), (cx + 20, g_(20), v), (cx + 52, g_(52), v), (cx + 71, -23, v), (cx + 77, -10, v)], 19, 4.2, 8, .45, (0, 0, 1)), WB, .84, 0) for v in (-50, -20, 26)]
    o['kit'] += [(*sweep([(cx + x, -32.3, v - 10), (cx + x, -32.9, v), (cx + x, -32.3, v + 10)], 5, 2.2, 6, .5), (.013, .013, .010), .8, 0) for v in (-50, -20, 26) for x in (-54, -31, 31, 54)]
    o['kit'] += [(*sweep([(cx + 73 * np.sign(math.cos(t)) * abs(math.cos(t)) ** .42, -20.5, -4 + 72 * np.sign(math.sin(t)) * abs(math.sin(t)) ** .42) for t in np.linspace(.35, 2 * math.pi + .35, 33)], 6.5, 6.5, 6, .9, (0, 1, 0)), (.030, .030, .021), .8, 0)]
    o['kit'] += [(*sweep([(cx + 58, -31, 40), (cx + 58, -34, 24), (cx + 58, -33, 4)], 15, 2.6, 8, .5), ORG, .75, 0)]
    for x, y, h_, r_, cc in ((14, -4, 92, 8, WH), (32, 5, 97, 8, ORG), (50, -6, 90, 8, WH)): V, T = lathe([(r_, 30), (r_, h_), (r_ - 1.6, h_ + 3), (2, h_ + 4)], 14); o['kit'].append((V + (x, y, 0), T, cc, .5, 0))
    o['kit'] += [(*box((74, 4, 64), (34, 13, 56)), PK, .7, 0), (*box((96, -5, 58), (22, 15, 56)), (.17, .15, .085), .7, 0)]
    o['flap'] = [(*sweep([(cx, 27, 60), (cx, 28.5, 76), (cx, 24, 85), (cx, 0, 90), (cx, -24, 85), (cx, -30.5, 74), (cx, -32, 52)], (146, 151, 154, 156, 155, 152, 140), 3.2, 10, .5), KG, .92, 0), (*sweep([(cx, -33.5, 66), (cx, -34.5, 54), (cx, -34, 44)], 26, 3, 8, .5), (.034, .037, .027), .8, 0)]
    o['pen'] = [(*lathe([(2, -62), (8.5, -61), (10, -58), (10.6, -40), (10.6, 36), (11, 38), (11, 50), (10, 51)], 18), WH, .42, 0), (*lathe([(3, -70), (6.5, -69), (8.8, -62), (8.8, -58)], 16), (.05, .055, .05), .5, 0), (*lathe([(10.75, -30), (10.75, 20)], 18, False), (.10, .16, .20), .5, 0)]; o['pencap'] = [(*lathe([(11.4, 38), (11.6, 40), (11.6, 53), (9.4, 57), (3, 58)], 18), ORG, .5, 0)]
    o['scrap'] = [(*sweep([(-10, -14, 27), (-6, -10, 34), (2, -4, 37), (9, 4, 34)], (24, 26, 22, 12), 1.2, 6, .5, (0, 1, .3)), PK, .6, 0)]
    # бляшанка 60×128 без написів: дві смуги, денце, кришка з язичком
    o['can'] = [(*lathe([(20, -66), (24, -67.5), (26, -66), (30, -58), (30, 44), (26.5, 54), (26.8, 56.5), (25.6, 56.6), (25, 54.5)], 30), (.42, .43, .43), .28, 1), (*lathe([(30.12, -50), (30.12, -6)], 30, False), (.02, .075, .05), .32, .4), (*lathe([(30.12, -3), (30.12, 2)], 30, False), (.42, .30, .06), .32, .5), (*box((4, 0, 56.4), (17, 11, 1.2)), (.42, .43, .43), .3, 1)]
    # лямка: пласка 44 мм, у кулаці зібрана до 22; зверху розходиться на стропи
    z = np.array([-360, -200, -110, -70, -45, 0, 45, 70, 110, 220, 420, 640, 760.]); w = [44, 44, 42, 34, 24, 22, 24, 34, 42, 44, 44, 42, 30]; h = [4, 4, 6, 12, 19, 21, 19, 12, 6, 4, 4, 5, 12]; P = np.stack([0 * z, 0 * z, z], 1); R = [(*sweep(P, w, h, 14, .75, (0, 1, 0)), (.045, .049, .036), .86, 0), (*lathe([(8, 752), (15, 756), (15, 772), (8, 776)], 16), ST, .35, 1)] + [(*sweep([(0, 0, 770), (x, y, 1300), (2.6 * x, 2.6 * y, 2300)], 3.4, 3.4, 5), (.40, .40, .36), .8, 0) for x, y in ((-70, -40), (-26, 60), (24, -66), (70, 40))]; o['riser_r'] = R; o['riser_l'] = R
    if check:   # лише для перевірки очима: полотно дверей і підвіконня
        o['leaf'] = [(*box((-250, 21, -160), (900, 42, 2050)), (.23, .19, .13), .6, 0), (*box((120, -3, 420), (560, 8, 620)), (.20, .165, .115), .6, 0), (*box((120, -3, -560), (560, 8, 820)), (.20, .165, .115), .6, 0)]; o['ledge'] = [(*box((0, 60, -70), (1500, 230, 140)), (.34, .33, .30), .85, 0)]
    return o
def bpy_items(check=True):   # у сцену Blender: {назва: об'єкт}
    import bpy; from br3_hands_anim import gun_mat; R = {}; mats = {}
    for nm, ps in items(check).items():
        V, T, mi = [], [], []; k = 0; me = bpy.data.meshes.new('p_' + nm)
        for v, t, c, ro, mt in ps:
            key = (c, ro, mt)
            if key not in mats: m = bpy.data.materials.new('m%d' % len(mats)); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = ro; b.inputs['Metallic'].default_value = mt; mats[key] = m
            me.materials.append(mats[key]); mi += [len(me.materials) - 1] * len(t); T.append(np.asarray(t) + k); V.append(v); k += len(v)
        V = np.concatenate(V).astype(float) * .001; me.from_pydata(V.tolist(), [], np.concatenate(T).tolist()); me.polygons.foreach_set('material_index', mi); me.update(); me.shade_smooth() if hasattr(me, 'shade_smooth') else None
        try: me.set_sharp_from_angle(angle=math.radians(38))
        except Exception: pass
        o = bpy.data.objects.new('p_' + nm, me); bpy.context.collection.objects.link(o); o.hide_render = True; R[nm] = o
    return R
