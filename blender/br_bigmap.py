# Батл Рояль — ВЕЛИКА карта 1×1 км (прототип). Стиль — реалістичний «військово-сільський» (приглушені кольори, цегла,
# бетон, іржавий профнастил, хвойні ліси, поля), але все — ВЛАСНЕ: рельєф, дороги, розташування й більшість моделей
# генеруються тут. Назви місць — свої. (Сторонні моделі зі Sketchfab, якщо будуть, — окремим набором + CREDITS.md.)
#
# Запуск (лише headless — скрипт чистить сцену):
#   E:\Blender\blender.exe -b --factory-startup --python blender/br_bigmap.py [-- <тека для карти-ескізу>]
# Пише в public/models/br/:
#   bigmap.glb      — рельєф (вершинні кольори + ваги текстур у трьох UV-шарах, як island3.glb)
#   bigmap_kit.glb  — прототипи K_<назва> (власні моделі; L_* — вершинний колір × детальна текстура за класом)
#   bigmap.json     — той самий формат, що island3.json (cell, half, e, step, n, h, place, foot, kinds, sway, poi)
# Координати в скрипті — Blender (x — схід, y — північ, z — вгору). У гру: three (x, z, −y).
import bpy, bmesh, os, sys, math, json, random
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.kdtree import KDTree

ROOT = r'D:\KICKplay-main'
_src = open(os.path.join(ROOT, 'blender', 'br_island3.py'), encoding='utf-8').read()
exec(compile(_src[:_src.index('# ── сцена: матеріал')], 'br_island3_head', 'exec'))   # палітра, Geo, box/cyl/prism…, моделі острова
OUT = os.path.join(ROOT, 'public', 'models', 'br')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
RNG = random.Random(4242)

TEXT.update(brick=2.0, asphalt=5.0, corr=1.6, concrete=3.0, dirt=4.0, paving=2.0, glass=2.6)   # нові класи поверхонь (tools/br_textures_extra.py)

# ── палітра «реалізм» ─────────────────────────────────────────
Q = {k: lin(v) for k, v in dict(
    brick='#8a4b38', dbrick='#6c3a2c', plas_w='#cfc8b8', plas_y='#c4b07e', plas_b='#93a3a6', plas_g='#a9ad97', plas_p='#b99a8a',
    conc='#9b988f', dconc='#727069', lconc='#b5b2a8', slate='#4d5257', tile='#8a4635', tin_g='#5b6b55', tin_r='#7e5236', tin_b='#5f6e78',
    wood='#6f5a45', dwood='#4e3f31', glass='#46545f', frame='#d6d3c9', dframe='#55524c', olive='#5a6142', dolive='#454a33', khaki='#8b8462',
    rust='#7a4a30', steel='#7b8187', dsteel='#4d5257', asph='#4a4b4c', line='#c9c6b8', red='#9a3a2e', white='#e3e1d8', black='#222426',
    cont_r='#8c3f30', cont_b='#3f5a6e', cont_g='#4f6447', cont_y='#b08a3a', sand='#a89b78', hay='#c2a35a').items()}

# ── будівельні дрібниці ───────────────────────────────────────
def walls(L, W):
    """матриці чотирьох фасадів прямокутника L×W (центр у 0): локально стіна — уздовж x, назовні — −y"""
    return [TR((0, -W / 2, 0)), TR((0, W / 2, 0), (0, 0, math.pi)), TR((-L / 2, 0, 0), (0, 0, -math.pi / 2)), TR((L / 2, 0, 0), (0, 0, math.pi / 2))]
def win(g, M, x, z, w=1.1, h=1.3, fr=None, sill=True):
    fr = fr or Q['frame']
    box(g, (w, 0.1, h), (x, -0.03, z), Q['glass'], M=M, jit=0, tex='glass')
    box(g, (0.07, 0.13, h), (x, -0.06, z), fr, M=M, tex='flat'); box(g, (w, 0.13, 0.07), (x, -0.06, z + h * 0.18), fr, M=M, tex='flat')
    box(g, (w + 0.14, 0.14, 0.09), (x, -0.06, z + h / 2 + 0.04), fr, M=M, tex='flat')
    if sill: box(g, (w + 0.26, 0.26, 0.07), (x, -0.12, z - h / 2 - 0.03), Q['lconc'], M=M, tex='concrete')
def door(g, M, x, w=1.0, h=2.1, z0=0.0, col=None):
    box(g, (w, 0.12, h), (x, -0.04, z0 + h / 2), col or Q['dwood'], M=M, tex='wood')
    box(g, (w + 0.16, 0.16, 0.1), (x, -0.06, z0 + h + 0.05), Q['frame'], M=M, tex='flat')
def foundation(g, L, W, top=0.45, col=None):
    """цоколь від −1.6 до top: ховає нерівність рельєфу під будинком"""
    box(g, (L + 0.24, W + 0.24, top + 1.6), (0, 0, (top - 1.6) / 2), col or Q['dconc'], tex='concrete')
def gable(g, L, W, z, rh, col, over=0.45, tex='roof', ends=None):
    """двосхилий дах: гребінь уздовж x"""
    prism(g, W + over * 2, L + over * 2, rh, (0, 0, z), col, rot=(0, 0, math.pi / 2), ends=ends if ends is not None else col, tex=tex)
def flat_roof(g, L, W, z, col=None, par=0.5):
    box(g, (L, W, 0.25), (0, 0, z + 0.12), col or Q['dconc'], tex='concrete')
    for (sx, sy, l, w) in ((0, -W / 2 + 0.12, L, 0.24), (0, W / 2 - 0.12, L, 0.24), (-L / 2 + 0.12, 0, 0.24, W), (L / 2 - 0.12, 0, 0.24, W)):
        box(g, (l, w, par), (sx, sy, z + 0.25 + par / 2), Q['conc'], tex='concrete')
def chimney(g, x, y, z0, h, col=None):
    box(g, (0.7, 0.7, h), (x, y, z0 + h / 2), col or Q['brick'], tex='brick'); box(g, (0.86, 0.86, 0.12), (x, y, z0 + h + 0.06), Q['dconc'], tex='concrete')

# ── будинки ───────────────────────────────────────────────────
@model('L_Bhouse1', 'wall', 4.6)
def _(g):   # цегляна хата, шифер
    L, W, H, z0 = 8.4, 6.6, 3.0, 0.45
    foundation(g, L, W, z0); box(g, (L, W, H), (0, 0, z0 + H / 2), Q['brick'], tex='brick', jit=0.03)
    box(g, (L + 0.06, W + 0.06, 0.2), (0, 0, z0 + H - 0.1), Q['lconc'], tex='concrete')
    gable(g, L, W, z0 + H, 2.4, Q['slate'], ends=Q['brick'])
    F, B, Lf, Rt = walls(L, W)
    door(g, F, -1.9, z0=z0); win(g, F, 0.6, z0 + 1.5); win(g, F, 2.7, z0 + 1.5)
    for x in (-2.2, 0.6, 2.7): win(g, B, x, z0 + 1.5)
    win(g, Lf, 0.0, z0 + 1.5); win(g, Rt, -1.2, z0 + 1.5); win(g, Rt, 1.4, z0 + 1.5, w=0.7)
    box(g, (1.8, 1.0, 0.3), (-1.9, -W / 2 - 0.5, z0 - 0.15), Q['conc'], tex='concrete')
    chimney(g, 1.8, 0.9, z0 + H, 3.1)
@model('L_Bhouse2', 'wall', 5.0)
def _(g):   # тинькована хата з ґанком, дах — зелений профнастил
    L, W, H, z0 = 9.4, 7.0, 3.1, 0.5
    foundation(g, L, W, z0); box(g, (L, W, H), (0, 0, z0 + H / 2), Q['plas_y'], tex='plaster', jit=0.03)
    box(g, (L + 0.05, W + 0.05, 0.45), (0, 0, z0 + 0.22), Q['dconc'], tex='concrete')
    gable(g, L, W, z0 + H, 2.2, Q['tin_g'], tex='corr', ends=Q['wood'])
    F, B, Lf, Rt = walls(L, W)
    door(g, F, 0.0, z0=z0); win(g, F, -2.6, z0 + 1.55); win(g, F, 2.6, z0 + 1.55)
    for x in (-2.8, 0.0, 2.8): win(g, B, x, z0 + 1.55)
    for M in (Lf, Rt): win(g, M, -1.4, z0 + 1.55); win(g, M, 1.4, z0 + 1.55)
    # ґанок
    box(g, (3.6, 2.0, 0.25), (0, -W / 2 - 1.0, z0 - 0.1), Q['conc'], tex='concrete')
    for x in (-1.6, 1.6): beam(g, (x, -W / 2 - 1.85, z0), (x, -W / 2 - 1.85, z0 + 2.5), 0.14, Q['wood'], tex='wood')
    box(g, (4.0, 2.4, 0.12), (0, -W / 2 - 1.1, z0 + 2.55), Q['tin_g'], rot=(-0.12, 0, 0), tex='corr')
    chimney(g, -2.4, 1.0, z0 + H, 2.9, Q['dbrick'])
@model('L_Bhouse3', 'wall', 5.2)
def _(g):   # двоповерховий, тиньк + цегляний низ, червона черепиця, балкон
    L, W, H, z0 = 9.6, 8.0, 6.2, 0.4
    foundation(g, L, W, z0)
    box(g, (L, W, 3.1), (0, 0, z0 + 1.55), Q['brick'], tex='brick', jit=0.03); box(g, (L, W, 3.1), (0, 0, z0 + 4.65), Q['plas_w'], tex='plaster', jit=0.03)
    box(g, (L + 0.1, W + 0.1, 0.22), (0, 0, z0 + 3.1), Q['lconc'], tex='concrete')
    gable(g, L, W, z0 + H, 2.6, Q['tile'], ends=Q['plas_w'])
    F, B, Lf, Rt = walls(L, W)
    door(g, F, -2.8, z0=z0)
    for fl in (0, 1):
        zc = z0 + fl * 3.1 + 1.6
        for x in ((-0.4, 2.8) if fl == 0 else (-2.8, -0.4, 2.8)): win(g, F, x, zc)
        for x in (-2.8, 0.0, 2.8): win(g, B, x, zc)
        for M in (Lf, Rt): win(g, M, -1.6, zc); win(g, M, 1.6, zc)
    # балкон
    box(g, (3.4, 1.3, 0.18), (1.2, -W / 2 - 0.65, z0 + 3.1), Q['conc'], tex='concrete')
    for x in (-0.45, 2.85): beam(g, (x, -W / 2 - 1.28, z0 + 3.2), (x, -W / 2 - 1.28, z0 + 4.2), 0.06, Q['dsteel'], tex='metal')
    beam(g, (-0.45, -W / 2 - 1.28, z0 + 4.2), (2.85, -W / 2 - 1.28, z0 + 4.2), 0.06, Q['dsteel'], tex='metal')
    for k in range(12): x = -0.3 + k * 0.27; beam(g, (x, -W / 2 - 1.28, z0 + 3.2), (x, -W / 2 - 1.28, z0 + 4.2), 0.025, Q['dsteel'], tex='metal')
    chimney(g, -2.2, 1.4, z0 + H, 3.0)
@model('L_Bapart', 'wall', 14.0)
def _(g):   # панельна чотириповерхівка 30×12
    L, W, z0, FH, NF = 30.0, 12.0, 0.5, 3.0, 4
    H = FH * NF
    foundation(g, L, W, z0, Q['dconc'])
    box(g, (L, W, H), (0, 0, z0 + H / 2), Q['conc'], tex='concrete', jit=0.02)
    flat_roof(g, L, W, z0 + H)
    box(g, (3.0, 3.0, 2.4), (6.0, 1.5, z0 + H + 1.45), Q['conc'], tex='concrete')                      # вихід на дах
    F, B, Lf, Rt = walls(L, W)
    for fl in range(NF):
        zc = z0 + fl * FH + 1.55
        for M, n, span in ((F, 10, L), (B, 10, L)):
            for k in range(n):
                x = -span / 2 + span / n * (k + 0.5)
                if M is F and fl == 0 and k in (2, 7): continue                                       # під'їзди
                win(g, M, x, zc, w=1.4, h=1.45)
        for M in (Lf, Rt):
            for x in (-3.0, 3.0): win(g, M, x, zc, w=1.2, h=1.45)
        for M in (F, B):                                                                               # шви панелей
            box(g, (L + 0.04, 0.06, 0.06), (0, -0.02, z0 + fl * FH), Q['dconc'], M=M, tex='flat')
    for k in (2, 7):                                                                                  # під'їзди з козирками
        x = -L / 2 + L / 10 * (k + 0.5)
        door(g, F, x, w=1.5, h=2.2, z0=z0, col=Q['dsteel'])
        box(g, (2.6, 1.6, 0.18), (x, -W / 2 - 0.8, z0 + 2.6), Q['dconc'], tex='concrete')
        box(g, (2.4, 1.6, 0.35), (x, -W / 2 - 0.8, z0 - 0.2), Q['conc'], tex='concrete')
    for fl in (1, 2, 3):                                                                               # балкони
        for k in (4, 5):
            x = -L / 2 + L / 10 * (k + 0.5); zb = z0 + fl * FH
            box(g, (2.4, 1.1, 0.15), (x, -W / 2 - 0.55, zb), Q['dconc'], tex='concrete')
            box(g, (2.4, 0.08, 1.0), (x, -W / 2 - 1.08, zb + 0.55), Q['plas_b'], tex='plaster')
@model('L_Bshop', 'wall', 6.4)
def _(g):   # магазин: плаский дах, вітрина, смуга під вивіску
    L, W, H, z0 = 13.0, 9.0, 4.0, 0.3
    foundation(g, L, W, z0); box(g, (L, W, H), (0, 0, z0 + H / 2), Q['plas_g'], tex='plaster', jit=0.03)
    flat_roof(g, L, W, z0 + H, par=0.6)
    F, B, Lf, Rt = walls(L, W)
    box(g, (L + 0.06, W + 0.06, 0.4), (0, 0, z0 + 0.2), Q['dbrick'], tex='brick')                    # цоколь
    for x in (-4.2, -1.4, 3.6):                                                                        # вітрини: скло в темній рамі з імпостами
        zc = z0 + 1.55; w_, h_ = 2.4, 2.3
        box(g, (w_, 0.1, h_), (x, -0.03, zc), Q['glass'], M=F, jit=0, tex='glass')
        for dx in (-w_ / 2, 0.0, w_ / 2): box(g, (0.09, 0.16, h_ + 0.09), (x + dx, -0.07, zc), Q['dframe'], M=F, tex='flat')
        for dz in (-h_ / 2, h_ * 0.28, h_ / 2): box(g, (w_ + 0.09, 0.16, 0.09), (x, -0.07, zc + dz), Q['dframe'], M=F, tex='flat')
        box(g, (w_ + 0.3, 0.3, 0.08), (x, -0.13, zc - h_ / 2 - 0.05), Q['lconc'], M=F, tex='concrete')
    door(g, F, 1.3, w=1.6, h=2.3, z0=z0, col=Q['dsteel'])
    box(g, (0.5, 0.05, 0.9), (1.3, -0.11, z0 + 1.55), Q['glass'], M=F, jit=0, tex='glass')              # віконце у дверях
    box(g, (L - 1.0, 0.16, 0.9), (0, -0.08, z0 + 3.3), Q['red'], M=F, tex='plaster')
    box(g, (5.2, 0.2, 0.46), (-2.6, -0.1, z0 + 3.3), Q['white'], M=F, tex='plaster')                   # табличка вивіски
    for k in range(7): box(g, (0.42, 0.22, 0.26), (-4.6 + k * 0.66, -0.11, z0 + 3.3), Q['red'], M=F, tex='flat')   # «літери»
    for M in (Lf, Rt, B): win(g, M, 0.0, z0 + 1.8, w=1.2, h=1.0)
    for M in (Lf, Rt): win(g, M, -2.6, z0 + 1.8, w=1.2, h=1.0); win(g, M, 2.6, z0 + 1.8, w=1.2, h=1.0)
    door(g, B, 3.6, w=1.0, h=2.1, z0=z0, col=Q['dsteel'])                                               # службовий вхід
    box(g, (L + 0.6, 1.8, 0.15), (0, -W / 2 - 0.9, z0 + 2.95), Q['dconc'], tex='concrete')
@model('L_Bwarehouse', 'wall', 14.0)
def _(g):   # склад 28×16, іржавий профнастил
    L, W, H = 28.0, 16.0, 7.0
    foundation(g, L, W, 0.3)
    box(g, (L, W, 1.2), (0, 0, 0.9), Q['dconc'], tex='concrete')
    box(g, (L, W, H - 1.5), (0, 0, 1.5 + (H - 1.5) / 2), Q['tin_r'], tex='corr', jit=0.03)
    gable(g, L, W, 0.3 + H - 0.3, 2.2, Q['rust'], over=0.4, tex='corr', ends=Q['tin_r'])
    F, B, Lf, Rt = walls(L, W)
    box(g, (6.0, 0.14, 5.0), (-6.0, -0.06, 2.8), Q['tin_b'], M=F, tex='corr'); box(g, (6.4, 0.2, 0.2), (-6.0, -0.1, 5.4), Q['dsteel'], M=F, tex='metal')
    door(g, F, 4.0, w=1.2, h=2.2, z0=0.3, col=Q['dsteel'])
    for M in (F, B):
        for x in (-11.0, 0.0, 9.0): box(g, (2.6, 0.1, 0.9), (x, -0.03, 5.6), Q['glass'], M=M, jit=0, tex='glass')
    box(g, (0.12, 4.0, 4.4), (L / 2 + 0.03, 0, 2.6), Q['tin_b'], tex='corr')
@model('L_Bhangar', 'wall', 14.0)
def _(g):   # аркова військова ангарна споруда: радіус 11, довжина 30, вісь — уздовж y
    R, Lh, n = 11.0, 30.0, 16
    ring = lambda y: [(R * math.cos(math.pi * k / n), y, R * math.sin(math.pi * k / n) * 0.82) for k in range(n + 1)]
    r0 = ring(-Lh / 2); r1 = ring(Lh / 2)
    V = r0 + r1; F = [(k, k + 1, n + 2 + k, n + 1 + k) for k in range(n)]
    g.add(V, F, Q['olive'], None, smooth=True, jit=0.04, tex='corr')
    g.add(V, [tuple(reversed(f)) for f in F], Q['dolive'], None, smooth=True, jit=0.02, tex='corr')   # зсередини
    for yy, flip in ((-Lh / 2, False), (Lh / 2, True)):                                                    # торці
        pts = [(R * math.cos(math.pi * k / n), yy, R * math.sin(math.pi * k / n) * 0.82) for k in range(n + 1)]
        cap = list(range(n + 1)); g.add(pts, [tuple(cap) if flip else tuple(reversed(cap))], Q['conc'], None, jit=0.02, tex='concrete')
    box(g, (12.0, 0.25, 6.5), (0, -Lh / 2 - 0.1, 3.25), Q['dsteel'], tex='corr')
    for x in (-6.2, 6.2): box(g, (0.4, 0.5, 6.9), (x, -Lh / 2 - 0.2, 3.45), Q['dconc'], tex='concrete')
    door(g, TR((0, -Lh / 2, 0)), 8.5, w=1.2, h=2.2, col=Q['dsteel'])
    box(g, (2 * R + 1.0, Lh + 1.0, 0.4), (0, 0, -0.1), Q['dconc'], tex='concrete')
    box(g, (2 * R + 1.0, Lh + 1.0, 1.6), (0, 0, -1.1), Q['dconc'], tex='concrete')
@model('L_Bbarracks', 'wall', 12.0)
def _(g):   # казарма 26×9
    L, W, H, z0 = 26.0, 9.0, 3.4, 0.5
    foundation(g, L, W, z0); box(g, (L, W, H), (0, 0, z0 + H / 2), Q['plas_w'], tex='plaster', jit=0.03)
    box(g, (L + 0.05, W + 0.05, 0.6), (0, 0, z0 + 0.3), Q['khaki'], tex='plaster')
    gable(g, L, W, z0 + H, 2.0, Q['slate'], ends=Q['plas_w'])
    F, B, Lf, Rt = walls(L, W)
    for M in (F, B):
        for k in range(8):
            x = -L / 2 + L / 8 * (k + 0.5)
            if M is F and k == 4: door(g, F, x, w=1.4, h=2.2, z0=z0, col=Q['olive']); continue
            win(g, M, x, z0 + 1.7, w=1.2, h=1.2)
    for M in (Lf, Rt): win(g, M, 0, z0 + 1.7, w=1.2, h=1.2)
    box(g, (3.0, 1.8, 0.14), (L / 16, -W / 2 - 0.9, z0 + 2.7), Q['tin_g'], tex='corr')
@model('L_Bbarn', 'wall', 8.0)
def _(g):   # дерев'яна стодола з ламаним дахом
    L, W, H = 16.0, 10.0, 4.4
    foundation(g, L, W, 0.25, Q['dconc'])
    box(g, (L, W, H), (0, 0, 0.25 + H / 2), Q['wood'], tex='wood', jit=0.05)
    z = 0.25 + H; Wl = W / 2 + 0.4
    prof = [(-Wl, z), (-W * 0.36, z + 2.0), (0, z + 3.1), (W * 0.36, z + 2.0), (Wl, z)]
    for i in range(4):
        (y0, z0_), (y1, z1) = prof[i], prof[i + 1]
        V = [(-L / 2 - 0.4, y0, z0_), (L / 2 + 0.4, y0, z0_), (L / 2 + 0.4, y1, z1), (-L / 2 - 0.4, y1, z1)]
        g.add(V, [(0, 1, 2, 3)], Q['tin_r'], None, jit=0.04, tex='corr'); g.add(V, [(3, 2, 1, 0)], Q['dwood'], None, jit=0.02, tex='wood')
    for sx in (-1, 1):   # фронтони
        pts = [(sx * L / 2, -W / 2, z), (sx * L / 2, -W * 0.36, z + 1.9), (sx * L / 2, 0, z + 3.0), (sx * L / 2, W * 0.36, z + 1.9), (sx * L / 2, W / 2, z)]
        g.add(pts, [tuple(range(5)) if sx > 0 else tuple(reversed(range(5)))], Q['wood'], None, jit=0.04, tex='wood')
        box(g, (0.14, 4.0, 3.6), (sx * (L / 2 + 0.05), 0, 2.05), Q['dwood'], tex='wood')
    F = walls(L, W)[0]
    for x in (-5.0, 0.0, 5.0): box(g, (1.0, 0.1, 0.7), (x, -0.03, 3.2), Q['black'], M=F, jit=0, tex='flat')
@model('L_Bsilo', 'wall', 3.6)
def _(g):   # два силоси з конусами й драбиною
    for (x, h) in ((-2.0, 15.0), (2.4, 12.5)):
        cyl(g, 2.1, 2.1, h, (x, 0, -0.5), Q['steel'], n=16, tex='corr', top=Q['steel'])
        cyl(g, 2.25, 0.35, 1.8, (x, 0, h - 0.5), Q['dsteel'], n=16, smooth=False, tex='metal')
        for z in range(1, int(h), 3): cyl(g, 2.16, 2.16, 0.12, (x, 0, z), Q['dsteel'], n=16, tex='metal')
    for k in range(26): beam(g, (-2.0 - 0.3, -2.18, 0.4 + k * 0.55), (-2.0 + 0.3, -2.18, 0.4 + k * 0.55), 0.04, Q['dsteel'], tex='metal')
    for sx in (-0.3, 0.3): beam(g, (-2.0 + sx, -2.18, 0), (-2.0 + sx, -2.18, 14.6), 0.05, Q['dsteel'], tex='metal')
    box(g, (8.6, 4.6, 0.5), (0.2, 0, -0.25), Q['dconc'], tex='concrete')
@model('L_Bwtower', 'wall', 2.6)
def _(g):   # водонапірна вежа
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)): beam(g, (sx * 2.2, sy * 2.2, -0.5), (sx * 1.4, sy * 1.4, 13.0), 0.22, Q['dsteel'], tex='metal')
    for z in (3.0, 7.0, 11.0):
        r = 2.2 - 0.8 * z / 13.5
        for (a, b) in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            beam(g, (a[0] * r, a[1] * r, z), (b[0] * r, b[1] * r, z), 0.1, Q['dsteel'], tex='metal')
    cyl(g, 3.2, 3.2, 4.2, (0, 0, 13.0), Q['rust'], n=16, tex='metal'); cyl(g, 3.35, 0.2, 1.5, (0, 0, 17.2), Q['dsteel'], n=16, smooth=False, tex='metal')
    cyl(g, 3.5, 3.5, 0.2, (0, 0, 12.9), Q['dsteel'], n=16, tex='metal')
@model('L_Bchurch', 'wall', 7.0)
def _(g):   # сільська церква з дзвіницею
    L, W, H = 14.0, 8.0, 6.5
    foundation(g, L, W, 0.4); box(g, (L, W, H), (0, 0, 0.4 + H / 2), Q['plas_w'], tex='plaster', jit=0.03)
    gable(g, L, W, 0.4 + H, 3.4, Q['tin_g'], tex='corr', ends=Q['plas_w'])
    box(g, (4.4, 4.4, 14.0), (-L / 2 - 1.8, 0, 7.0), Q['plas_w'], tex='plaster')
    cyl(g, 3.3, 0.0, 5.5, (-L / 2 - 1.8, 0, 14.0), Q['tin_g'], n=8, phase=math.pi / 8, smooth=False, tex='corr')
    beam(g, (-L / 2 - 1.8, 0, 19.4), (-L / 2 - 1.8, 0, 21.0), 0.08, Q['dsteel'], tex='metal'); beam(g, (-L / 2 - 1.8, -0.4, 20.5), (-L / 2 - 1.8, 0.4, 20.5), 0.08, Q['dsteel'], tex='metal')
    F, B, Lf, Rt = walls(L, W)
    for M in (F, B):
        for x in (-3.5, 0.0, 3.5): win(g, M, x + 1.0, 3.4, w=1.0, h=2.4)
    M = TR((-L / 2 - 4.0, 0, 0), (0, 0, -math.pi / 2)); door(g, M, 0, w=1.6, h=2.8)
    for z in (5.5, 9.0, 12.0): win(g, M, 0, z, w=0.9, h=1.4, sill=False)
@model('L_Bwatch', 'wall', 2.0)
def _(g):   # військова вежа спостереження
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)): beam(g, (sx * 1.7, sy * 1.7, -0.5), (sx * 1.3, sy * 1.3, 7.0), 0.2, Q['dolive'], tex='metal')
    for z in (2.5, 5.0):
        for (a, b) in (((-1, -1), (1, 1)), ((1, -1), (-1, 1))): beam(g, (a[0] * 1.6, a[1] * 1.6, z - 2.2), (b[0] * 1.5, b[1] * 1.5, z), 0.08, Q['dolive'], tex='metal')
    box(g, (3.6, 3.6, 0.25), (0, 0, 7.1), Q['wood'], tex='wood')
    for M in walls(3.4, 3.4): box(g, (3.4, 0.12, 1.1), (0, 0, 7.8), Q['olive'], M=M, tex='wood')
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)): beam(g, (sx * 1.65, sy * 1.65, 7.2), (sx * 1.65, sy * 1.65, 9.4), 0.12, Q['dwood'], tex='wood')
    cyl(g, 2.9, 0.2, 1.3, (0, 0, 9.3), Q['tin_g'], n=4, phase=math.pi / 4, smooth=False, tex='corr')
    for k in range(13): beam(g, (-0.4, -1.95, k * 0.55), (0.4, -1.95, k * 0.55), 0.04, Q['dsteel'], tex='metal')
@model('L_Bradio', 'wall', 2.4)
def _(g):   # ґратчаста радіощогла 36 м, червоно-білі секції
    H = 36.0; n = 12
    tri3 = lambda z: [((1.9 - 1.5 * z / H) * math.cos(a), (1.9 - 1.5 * z / H) * math.sin(a), z) for a in (0.0, 2.094, 4.189)]
    for i in range(n):
        z0, z1 = H * i / n, H * (i + 1) / n; c = Q['red'] if i % 2 else Q['white']
        A, B = tri3(z0), tri3(z1)
        for k in range(3):
            beam(g, A[k], B[k], 0.14, c, tex='metal'); beam(g, A[k], B[(k + 1) % 3], 0.06, Q['steel'], tex='metal'); beam(g, B[k], B[(k + 1) % 3], 0.06, Q['steel'], tex='metal')
    for k in range(3): a = k * 2.094 + 0.5; box(g, (0.6, 0.25, 1.2), (0.9 * math.cos(a), 0.9 * math.sin(a), 30.0), Q['white'], rot=(0, 0, a), tex='metal')
    box(g, (4.6, 4.6, 0.6), (0, 0, -0.2), Q['dconc'], tex='concrete')
@model('L_Bgarage', 'wall', 7.4)
def _(g):   # ряд із 4 гаражів
    L, W, H = 14.0, 6.0, 2.7
    foundation(g, L, W, 0.15); box(g, (L, W, H), (0, 0, 0.15 + H / 2), Q['brick'], tex='brick', jit=0.03)
    box(g, (L + 0.5, W + 0.6, 0.25), (0, 0, 0.15 + H + 0.12), Q['dsteel'], rot=(0.04, 0, 0), tex='corr')
    F = walls(L, W)[0]
    for k in range(4):
        x = -L / 2 + L / 4 * (k + 0.5)
        box(g, (2.6, 0.12, 2.2), (x, -0.05, 1.25), [Q['tin_b'], Q['tin_g'], Q['rust'], Q['dsteel']][k], M=F, tex='corr')
@model('L_Bshed', 'wall', 2.2)
def _(g):   # сарайчик із профнастилу
    L, W, H = 4.0, 3.2, 2.4
    foundation(g, L, W, 0.1); box(g, (L, W, H), (0, 0, 0.1 + H / 2), Q['tin_r'], tex='corr', jit=0.05)
    box(g, (L + 0.4, W + 0.5, 0.12), (0, 0, 0.1 + H + 0.15), Q['rust'], rot=(0.1, 0, 0), tex='corr')
    door(g, walls(L, W)[0], 0.6, w=0.9, h=2.0, z0=0.1, col=Q['dsteel'])
@model('L_Bwall', 'wall', 2.0)
def _(g):   # бетонна панель паркану 4×2.4 (вздовж x)
    box(g, (4.0, 0.22, 3.2), (0, 0, 0.8), Q['conc'], tex='concrete', jit=0.03)
    for x in (-1.0, 0.0, 1.0): box(g, (0.9, 0.24, 0.06), (x, 0, 1.9), Q['dconc'], tex='flat')
@model('L_Bfence', 'low', 2.0)
def _(g):   # дерев'яний паркан 4 м
    for x in (-1.95, 0.0, 1.95): beam(g, (x, 0, -0.3), (x, 0, 1.3), 0.12, Q['dwood'], tex='wood')
    for z in (0.35, 0.95): box(g, (4.0, 0.05, 0.12), (0, 0.06, z), Q['wood'], tex='wood')
    for k in range(18): x = -1.9 + k * 0.224; box(g, (0.13, 0.03, 1.25 + 0.1 * RNG.random()), (x, 0.1, 0.6), mixc(Q['wood'], Q['dwood'], RNG.random()), tex='wood')
@model('L_Bwall_dn', 'low', None)
def _(g):   # пролом у паркані: повалена панель на уламках + обламаний пеньок панелі
    box(g, (3.9, 3.1, 0.22), (0.2, -1.9, 0.24), Q['conc'], rot=(0.1, 0.03, 0.16), tex='concrete', jit=0.03)
    box(g, (1.2, 0.22, 0.85), (-1.9, 0.0, 0.42), Q['conc'], rot=(0, 0.06, 0), tex='concrete', jit=0.03)
    box(g, (0.7, 0.22, 0.5), (2.3, 0.0, 0.25), Q['dconc'], rot=(0, -0.1, 0), tex='concrete', jit=0.03)
    for (x, y, sz, a) in ((-0.9, 0.5, 0.5, 0.4), (0.6, 0.8, 0.38, 1.1), (1.5, 0.3, 0.3, 2.0), (-0.2, 1.3, 0.26, 0.7), (1.1, -0.2, 0.34, 2.6)):
        box(g, (sz, sz * 0.8, sz * 0.5), (x, y, sz * 0.22), Q['dconc'], rot=(0.2, 0.1, a), tex='concrete', jit=0.05)
@model('L_Btank', 'wall', 3.4)
def _(g):   # покинутий танк (власна форма, не копія): клиноподібний корпус, восьмигранна башта, гусениці з котками
    ol, do, st, bk = Q['olive'], Q['dolive'], Q['dsteel'], Q['black']
    V = [(-3.1, -1.15, 0.55), (2.6, -1.15, 0.55), (3.3, -1.15, 1.0), (2.2, -1.15, 1.45), (-3.1, -1.15, 1.45), (-3.3, -1.15, 1.0),
         (-3.1, 1.15, 0.55), (2.6, 1.15, 0.55), (3.3, 1.15, 1.0), (2.2, 1.15, 1.45), (-3.1, 1.15, 1.45), (-3.3, 1.15, 1.0)]
    F = [(0, 1, 2, 3, 4, 5), (11, 10, 9, 8, 7, 6), (0, 6, 7, 1), (1, 7, 8, 2), (2, 8, 9, 3), (3, 9, 10, 4), (4, 10, 11, 5), (5, 11, 6, 0)]
    g.add(V, F, ol, None, jit=0.04, tex='metal')
    for sd in (-1, 1):
        yc = sd * 1.44
        box(g, (5.3, 0.56, 0.5), (-0.15, yc, 0.42), bk, tex='flat', jit=0.03)                     # гусениця: стрічка між ведучим і лінивцем
        for (x, z, r) in ((2.6, 0.5, 0.46), (-2.9, 0.5, 0.46)): cyl(g, r, r, 0.56, (x, yc + 0.28, z), bk, n=10, rot=(math.pi / 2, 0, 0), tex='flat')
        for k in range(5): cyl(g, 0.33, 0.33, 0.62, (-2.05 + k * 0.98, yc + 0.31, 0.36), st, n=10, rot=(math.pi / 2, 0, 0), tex='metal')
        box(g, (6.3, 0.74, 0.06), (-0.05, yc, 1.03), do, tex='metal', jit=0.03)                    # надгусенична полиця
        box(g, (1.1, 0.5, 0.3), (-1.9 + (0.9 if sd > 0 else 0.0), sd * 1.48, 1.22), do, tex='metal', jit=0.04)   # ящик ЗІП
    cyl(g, 1.3, 1.05, 0.68, (-0.35, 0, 1.45), ol, n=8, smooth=False, phase=math.pi / 8, tex='metal')    # башта
    box(g, (0.55, 0.95, 0.5), (0.85, 0, 1.8), do, tex='metal', jit=0.03)                           # маска гармати
    el = 0.07; dx_, dz_ = math.cos(el), math.sin(el)
    cyl(g, 0.1, 0.085, 3.5, (0.95, 0, 1.82), do, n=8, rot=(0, math.pi / 2 - el, 0), tex='metal')
    cyl(g, 0.14, 0.14, 0.4, (0.95 + 3.2 * dx_, 0, 1.82 + 3.2 * dz_), st, n=8, rot=(0, math.pi / 2 - el, 0), tex='metal')
    cyl(g, 0.34, 0.3, 0.24, (-0.75, 0.42, 2.13), do, n=8, tex='metal'); box(g, (0.5, 0.5, 0.05), (-1.05, 0.42, 2.5), do, rot=(0, -1.1, 0), tex='metal', jit=0.02)   # люк відкинуто
    box(g, (0.55, 1.5, 0.42), (-1.75, 0, 1.78), do, tex='metal', jit=0.04)                         # кошик на кормі башти
    for sd in (-1, 1): cyl(g, 0.26, 0.26, 0.85, (-2.95, sd * 0.55 + 0.42, 1.68), mixc(do, Q['rust'], 0.35), n=8, rot=(math.pi / 2, 0, 0), tex='metal')   # бочки
    beam(g, (-1.3, -0.75, 2.13), (-1.42, -0.8, 3.9), 0.03, bk, tex='flat')
def container(g, col):
    L, W, H = 6.06, 2.44, 2.6
    box(g, (L, W, H), (0, 0, H / 2), col, tex='corr', jit=0.04)
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1)): box(g, (0.16, 0.16, H + 0.02), (sx * (L / 2 - 0.06), sy * (W / 2 - 0.06), H / 2), shade(col, 0.7), tex='metal')
    box(g, (0.08, W - 0.2, H - 0.2), (L / 2 + 0.02, 0, H / 2), shade(col, 0.85), tex='metal')
    for y in (-0.5, 0.5): beam(g, (L / 2 + 0.08, y, 0.2), (L / 2 + 0.08, y, H - 0.2), 0.05, Q['dsteel'], tex='metal')
@model('L_Bcont_r', 'wall', 2.4)
def _(g): container(g, Q['cont_r'])
@model('L_Bcont_b', 'wall', 2.4)
def _(g): container(g, Q['cont_b'])
@model('L_Bcont_g', 'wall', 2.4)
def _(g): container(g, Q['cont_g'])
@model('L_Bcont_y', 'wall', 2.4)
def _(g): container(g, Q['cont_y'])
@model('L_Bpole', 'tree', 0.2)
def _(g):   # дерев'яний електростовп
    cyl(g, 0.15, 0.11, 9.5, (0, 0, -0.5), Q['dwood'], n=6, tex='wood')
    box(g, (0.12, 1.8, 0.12), (0, 0, 8.4), Q['dwood'], tex='wood')
    for y in (-0.75, 0.0, 0.75): cyl(g, 0.05, 0.04, 0.2, (0, y, 8.46), Q['white'], n=5, tex='flat')
@model('L_bridge_c', 'none', 0.5)
def _(g):   # бетонний міст: уздовж x, довжина 40, ширина проїзду 8, верх настилу z=0
    L, W = 40.0, 9.4
    box(g, (L, W, 1.1), (0, 0, -0.55), Q['conc'], tex='concrete', jit=0.02)
    box(g, (L, 7.6, 0.04), (0, 0, 0.01), Q['asph'], tex='asphalt', jit=0.02)
    for sy in (-1, 1):
        box(g, (L, 0.5, 0.3), (0, sy * (W / 2 - 0.25), 0.15), Q['lconc'], tex='concrete')
        for k in range(21): x = -L / 2 + 1 + k * 1.9; beam(g, (x, sy * (W / 2 - 0.2), 0.3), (x, sy * (W / 2 - 0.2), 1.25), 0.1, Q['dsteel'], tex='metal')
        beam(g, (-L / 2, sy * (W / 2 - 0.2), 1.25), (L / 2, sy * (W / 2 - 0.2), 1.25), 0.12, Q['steel'], tex='metal')
    for x in (-10.0, 10.0):
        box(g, (1.6, 7.0, 10.0), (x, 0, -6.1), Q['dconc'], tex='concrete')
        box(g, (2.2, 8.6, 0.5), (x, 0, -1.35), Q['conc'], tex='concrete')
    for sx in (-1, 1): box(g, (2.0, W, 6.0), (sx * (L / 2 - 1.0), 0, -3.6), Q['dconc'], tex='concrete')   # «підходи» в береги
@model('L_pier_c', 'none', 0.5)
def _(g):   # бетонний пірс 34×8 на палях, верх z=0
    L, W = 34.0, 8.0
    box(g, (L, W, 0.8), (0, 0, -0.4), Q['conc'], tex='concrete')
    for x in range(-15, 16, 6):
        for y in (-3.2, 3.2): cyl(g, 0.4, 0.4, 7.0, (x, y, -7.4), Q['dconc'], n=8, tex='concrete')
    for k in range(6): cyl(g, 0.22, 0.25, 0.6, (-14 + k * 5.6, 3.6, 0.0), Q['dsteel'], n=8, tex='metal')
@model('L_Bbarrier', 'low', 1.5)
def _(g):   # бетонний відбійник 3 м
    V = [(-1.5, -0.3, 0), (1.5, -0.3, 0), (1.5, 0.3, 0), (-1.5, 0.3, 0), (-1.5, -0.12, 0.35), (1.5, -0.12, 0.35), (1.5, 0.12, 0.35), (-1.5, 0.12, 0.35),
         (-1.5, -0.09, 0.85), (1.5, -0.09, 0.85), (1.5, 0.09, 0.85), (-1.5, 0.09, 0.85)]
    F = [(0, 1, 5, 4), (4, 5, 9, 8), (2, 3, 7, 6), (6, 7, 11, 10), (8, 9, 10, 11), (0, 4, 8, 11, 7, 3), (1, 2, 6, 10, 9, 5)]
    g.add(V, F, Q['lconc'], None, jit=0.04, tex='concrete')
@model('L_Bsandbag', 'low', 1.6)
def _(g):   # мішки з піском, дуга 3 м
    for row in range(3):
        n = 6 - row
        for k in range(n):
            x = -1.35 + (k + row * 0.5) * 0.54; ico(g, 0.3, (x, 0, 0.18 + row * 0.27), mixc(Q['sand'], Q['khaki'], RNG.random()), (0.95, 0.55, 0.42), sub=1, smooth=True, jitter=0.06, tex='fabric')
@model('L_Bcar', 'wall', 2.2)
def _(g):   # покинута легковичка (іржава)
    c = mixc(Q['plas_b'], Q['rust'], 0.45)
    box(g, (4.2, 1.7, 0.75), (0, 0, 0.62), c, tex='metal', jit=0.06)
    V = [(-1.2, -0.78, 1.0), (1.0, -0.78, 1.0), (1.0, 0.78, 1.0), (-1.2, 0.78, 1.0), (-0.85, -0.7, 1.55), (0.55, -0.7, 1.55), (0.55, 0.7, 1.55), (-0.85, 0.7, 1.55)]
    g.add(V, [(4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)], Q['glass'], None, jit=0, tex='glass')
    box(g, (1.42, 1.42, 0.06), (-0.15, 0, 1.56), c, tex='metal')
    for (x, y) in ((-1.35, -0.8), (1.35, -0.8), (1.35, 0.8), (-1.35, 0.8)): cyl(g, 0.33, 0.33, 0.22, (x, y - 0.11 * (1 if y < 0 else -1) * 0 , 0.33), Q['black'], n=10, rot=(math.pi / 2, 0, 0), tex='flat')
# ── дерева й кущі: реалістичніші пропорції, приглушені кольори ──
BARK2 = lin('#5e5246')
def pine_tall(g, h, n, ca, cb, base=0.4, rw=0.62):
    cyl(g, 0.34 * h / 14, 0.06, h * 0.98, (0, 0, -0.4), BARK2, n=7, tex='bark')
    for k in range(n):
        t = k / (n - 1); z = h * (base + (0.93 - base) * t); r = (1.0 - 0.78 * t) * h * rw / 6.5 * 2.0; m = 6 if t < 0.5 else 5; ph = RNG.random() * 3
        c = mixc(ca, cb, t * 0.7 + RNG.random() * 0.3)
        for j in range(m):
            a = ph + j / m * math.tau; d = Vector((math.cos(a), math.sin(a), -0.35)).normalized()
            card(g, (0, 0, z), Vector((0, 0, z)) + d * r, r * 1.1, 1, c, cross=False, side=(-math.sin(a), math.cos(a), 0))
    card(g, (0, 0, h * 0.86), (0, 0, h * 1.03), h * 0.12, 1, cb)
PG = [lin('#34472f'), lin('#3f5235'), lin('#4a5c3b')]
@model('L_pine_t1', 'tree', 0.5)
def _(g): pine_tall(g, 15.0, 7, PG[0], PG[2])
@model('L_pine_t2', 'tree', 0.45)
def _(g): pine_tall(g, 12.0, 6, PG[1], PG[2], base=0.45)
@model('L_pine_t3', 'tree', 0.45)
def _(g): pine_tall(g, 18.0, 8, PG[0], PG[1], base=0.5, rw=0.5)
@model('L_pine_t4', 'tree', 0.4)
def _(g): pine(g, 7.5, 5, lin('#33472f'), lin('#45573a'))                       # молода ялинка (гілки до землі)
OG = [lin('#4b5f31'), lin('#566a37'), lin('#617340')]
@model('L_tree_oak1', 'tree', 0.7)
def _(g): tree_round(g, OG, 1.7)
@model('L_tree_oak2', 'tree', 0.6)
def _(g): tree_tall(g, [lin('#55693a'), lin('#5f7240'), lin('#6c7c46')], 1.5)
@model('L_birch_m', 'tree', 0.4)
def _(g):
    cyl(g, 0.22, 0.08, 10.0, (0, 0, -0.4), lin('#dcd8cc'), n=8, tex='bark')
    cols = [lin('#6f7f40'), lin('#7c8a48'), lin('#677836')]
    crown(g, (0, 0, 6.6), 2.0, 11, cols, zs=1.1, size=0.95); crown(g, (0, 0, 8.8), 1.5, 8, cols, zs=1.2, size=0.95)
@model('L_bush_m1')
def _(g): bush(g, 4, lin('#4f6134'), lin('#5c6d3c'), s=1.2)
@model('L_bush_m2')
def _(g): bush(g, 3, lin('#56683a'), lin('#6a7744'), s=0.95)
@model('L_grass_m')
def _(g):
    for k in range(11):
        a = RNG.random() * math.tau; r = RNG.random() * 0.55; x, y = r * math.cos(a), r * math.sin(a); h = 0.45 + RNG.random() * 0.45
        tx = (RNG.random() - 0.5) * 0.5; ty = (RNG.random() - 0.5) * 0.5
        tri(g, (x - 0.07, y, -0.05), (x + 0.07, y, -0.05), (x + tx, y + ty, h), 0.03, mixc(lin('#6e7740'), lin('#8a8650'), RNG.random()), jit=0.05)
@model('L_hay_r', 'low', 0.8)
def _(g):   # рулон сіна
    cyl(g, 0.75, 0.75, 1.3, (0, -0.65, 0.75), Q['hay'], n=14, rot=(-math.pi / 2, 0, 0), tex='thatch')

# ══ РЕЛЬЄФ ═══════════════════════════════════════════════════
E = 576.0; STEP = 4.0; N = int(round(2 * E / STEP)) + 1; HALF = 512.0; CELL = HALF / 5.0
xs = np.linspace(-E, E, N, dtype=np.float64)
XX, YY = np.meshgrid(xs, xs)                    # рядок j — Blender y = −E + j*STEP
def sstep(a, b, x): t = np.clip((x - a) / (b - a), 0.0, 1.0); return t * t * (3 - 2 * t)
def sst(a, b, x): t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def fbm(scale, octv, seed):
    out = np.empty((N, N))
    for j in range(N):
        for i in range(N):
            out[j, i] = noise.fractal(Vector((xs[i] * scale + seed * 17.3, xs[j] * scale - seed * 9.1, seed * 3.7)), 1.0, 2.0, octv)
    return out
def dist(c): return np.hypot(XX - c[0], YY - c[1])
def smooth_line(pts, step=2.0):
    P_ = [Vector((p[0], p[1])) for p in pts]; P_ = [P_[0] * 2 - P_[1]] + P_ + [P_[-1] * 2 - P_[-2]]; out = []
    for i in range(1, len(P_) - 2):
        a, b, c, d = P_[i - 1], P_[i], P_[i + 1], P_[i + 2]; n = max(2, int((c - b).length / step))
        for k in range(n):
            t = k / n; t2 = t * t; t3 = t2 * t
            out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3))
    out.append(P_[-2]); return out
def dfield(lines, maxd, vals=None):
    """відстань від вузлів сітки до ламаних (до maxd); vals — значення в точках ламаних (повертається найближче)"""
    D = np.full((N, N), maxd); V = np.zeros((N, N)) if vals is not None else None; r = int(maxd / STEP) + 1
    for li, ln in enumerate(lines):
        for pi_, p in enumerate(ln):
            ci = int(round((p.x + E) / STEP)); cj = int(round((p.y + E) / STEP))
            i0 = max(0, ci - r); i1 = min(N, ci + r + 1); j0 = max(0, cj - r); j1 = min(N, cj + r + 1)
            if i0 >= i1 or j0 >= j1: continue
            d = np.hypot(XX[j0:j1, i0:i1] - p.x, YY[j0:j1, i0:i1] - p.y)
            m = d < D[j0:j1, i0:i1]
            D[j0:j1, i0:i1] = np.where(m, d, D[j0:j1, i0:i1])
            if vals is not None: V[j0:j1, i0:i1] = np.where(m, vals[li][pi_], V[j0:j1, i0:i1])
    return (D, V) if vals is not None else D
def samp(F, x, y):
    fx = min(max((x + E) / STEP, 0), N - 1.001); fy = min(max((y + E) / STEP, 0), N - 1.001); i = int(fx); j = int(fy); tx = fx - i; ty = fy - j
    return float((F[j, i] * (1 - tx) + F[j, i + 1] * tx) * (1 - ty) + (F[j + 1, i] * (1 - tx) + F[j + 1, i + 1] * tx) * ty)

# ── ключові місця (власні назви) ──
TOWN = (130.0, -70.0)      # Озерне — містечко з панельками
VIL = (-290.0, -105.0)     # Вербівка — село з церквою
FARM = (-205.0, 238.0)      # Колгосп «Сонячний» — стодоли, силоси, поля
BASE = (300.0, 262.0)      # Військова частина — плато, ангари
PORT = (235.0, -400.0)     # Порт — склади, контейнери, пірс
QUARRY = (-250.0, -315.0)  # Кар'єр
MOUNT = (-315.0, 300.0)    # Лиса гора з радіовежею
LAKE = (358.0, -102.0)     # озеро: мале (R_LAKE) і на межі клітинок I6/I7 — у кожній лишається суша для фіналу (власник 2026-12-10)
R_LAKE = 38.0

print('noise…')
n_coast = fbm(0.0045, 3, 1.0); n_low = fbm(0.0042, 4, 2.0); n_mid = fbm(0.013, 4, 3.0); n_hi = fbm(0.045, 3, 4.0)
n_col = fbm(0.009, 3, 5.0); n_for = fbm(0.0065, 4, 6.0); n_edge = fbm(0.06, 2, 7.0)
print('terrain…')
p = 14.0; R0 = 506.0         # острів майже на всю сітку 10×10 (±512): у кожній клітинці, і в кутових, є суша (власник 2026-12-10: «по краях клітинки є, а там уже море»)
d = (np.abs(XX / R0) ** p + np.abs(YY / R0) ** p) ** (1 / p)
s = R0 * (1 - d) + 44.0 * n_coast + 10.0 * n_mid                       # >0 — суша (≈ метри вглиб від берега)
def smin(a, b, k): h_ = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h_) + a * h_ - k * h_ * (1 - h_)
# затоки — неглибокі й на межах клітинок, щоб жодна клітинка не стала суцільним морем
s = smin(s, dist((330.0, -560.0)) - 100.0, 40.0)                     # південна затока біля порту (межа H/I)
s = smin(s, dist((-560.0, 205.0)) - 100.0, 40.0)                     # західна затока
s = smin(s, dist((205.0, 580.0)) - 100.0, 40.0)                      # північна бухта
s = smin(s, dist((-205.0, -580.0)) - 90.0, 30.0)

inland = sstep(6.0, 90.0, s)
h = np.where(s > 0, 1.6 * sstep(0.0, 14.0, s), np.maximum(-12.0, s * 0.22))
h = h + inland * (9.0 + 13.0 * n_low + 3.5 * n_mid)
rm = dist(MOUNT)
h = h + sstep(0.0, 40.0, s) * (58.0 * np.exp(-(rm / 165.0) ** 2) * (0.82 + 0.35 * n_mid) + 7.0 * np.exp(-(rm / 120.0) ** 2) * np.abs(n_hi))
h = h + inland * 14.0 * np.exp(-(dist((60.0, 330.0)) / 150.0) ** 2) * (0.7 + 0.5 * n_mid)        # північні пагорби
# плато частини
pm = sstep(125.0, 95.0, dist(BASE) + 8.0 * n_mid); h = h * (1 - pm) + 27.0 * pm
# містечко й село — пологі
for c, R1, R2_, base_h, keep_ in ((TOWN, 210.0, 150.0, 7.0, 0.25), (VIL, 160.0, 105.0, 11.0, 0.25), (FARM, 140.0, 85.0, 17.0, 0.1)):
    k_ = sstep(R1, R2_, dist(c) + 10.0 * n_mid); h = h * (1 - k_) + (base_h + keep_ * (h - base_h)) * k_
# порт — низько біля води
k_ = sstep(120.0, 70.0, dist(PORT)) * (s > 0); h = h * (1 - k_) + 2.6 * k_
print('river & lake…')
RIVER = smooth_line([(-200, 620), (-175, 430), (-125, 300), (-62, 190), (-22, 88), (8, 0), (-8, -112), (-38, -222), (-22, -330), (-42, -440), (-62, -620)], 2.0)
D_riv = dfield([RIVER], 160.0)
WR = 9.0                                                                     # пів-ширини русла
valley = 0.9 + np.maximum(0.0, D_riv - WR - 2.0) * 0.30
h = np.minimum(h, np.where(D_riv < 150.0, valley + 0.0 * n_mid, 1e9))
h = np.where(D_riv < WR, -2.6 + 1.2 * sstep(WR - 4.0, WR, D_riv), h)
h = np.where((D_riv >= WR) & (D_riv < WR + 2.0), np.minimum(h, 0.4 + 0.5 * (D_riv - WR)), h)
rl = dist(LAKE) + 8.0 * n_mid
lv = 0.9 + np.maximum(0.0, rl - R_LAKE - 2.0) * 0.22
h = np.minimum(h, lv); h = np.where(rl < R_LAKE, -3.2 * sstep(R_LAKE, R_LAKE - 22.0, rl) - 0.4, h)
# кар'єр: котлован терасами
rq = dist(QUARRY) + 6.0 * n_mid
qb = samp(h, *QUARRY)
qd = np.clip((75.0 - rq) / 10.0, 0, 4.0); qd = np.floor(qd) + sstep(0.75, 1.0, qd - np.floor(qd))
h = np.where(rq < 75.0, np.minimum(h, qb - qd * 3.2), h)

# ── дороги: траси шукаються по рельєфу (A* з ціною за ухил, бокові схили, річку), далі «натягуються» й згладжуються ──
print('roads…')
import heapq
pj_, pi0_ = np.unravel_index(int(np.argmax(np.where(rm < 120, h, -1e9))), h.shape); PEAK = (float(xs[pi0_]), float(xs[pj_]))
BA = 0.06; cb, sb = math.cos(BA), math.sin(BA)
def bxy(dx, dy): return (BASE[0] + dx * cb - dy * sb, BASE[1] + dx * sb + dy * cb)
WALL_H = (75.0, 68.0)
def frame(c, th):
    eu = Vector((math.cos(th), math.sin(th))); ev = Vector((-math.sin(th), math.cos(th))); c = Vector(c)
    return lambda u, v: c + eu * u + ev * v
TH_T = 0.35; TF = frame(TOWN, TH_T)            # сітка вулиць Озерного
TH_V = 0.08; VF = frame(VIL, TH_V)             # головна вулиця Вербівки
FR = frame(FARM, 0.3)
_g0y, _g0x = np.gradient(h, STEP); slope0 = np.hypot(_g0x, _g0y)
# непрохідне: море й озеро, котлован, територія частини, будівлі порту/колгоспу/вежі (їх ставимо «силою»)
blk = ((h < 0.6) & (D_riv >= WR + 2.0)) | (rl < R_LAKE + 6.0) | (rq < 74.0) | (np.maximum(np.abs(XX), np.abs(YY)) > E - 24.0)
_lx = (XX - BASE[0]) * cb + (YY - BASE[1]) * sb; _ly = -(XX - BASE[0]) * sb + (YY - BASE[1]) * cb
blk |= (np.abs(_lx) < WALL_H[0] + 8.0) & (np.abs(_ly) < WALL_H[1] + 8.0)
for (c_, r_) in ((FR(8, 0), 42.0), (Vector(PORT) + Vector((-62, 30)), 27.0), (Vector(PORT) + Vector((-12, 34)), 18.0), (Vector(PORT) + Vector((25, 30)), 18.0),
                 (Vector(PORT) + Vector((-37, 2)), 26.0), (Vector(PEAK), 12.0)):
    blk |= dist((c_[0], c_[1])) < r_
BL = blk.reshape(-1).tolist(); HL = h.reshape(-1).tolist(); SL = slope0.reshape(-1).tolist(); RV = (D_riv < WR + 2.0).reshape(-1).tolist()
RN = np.full((N, N), 99.0).reshape(-1).tolist()                     # відстань до вже прокладених доріг (щоб нові не йшли поверх)
def cell(p): return (min(N - 1, max(0, int(round((p[0] + E) / STEP)))), min(N - 1, max(0, int(round((p[1] + E) / STEP)))))
def wpt(i, j): return Vector((-E + i * STEP, -E + j * STEP))
def land(p):
    """точка на суші й не в забороненому — інакше зсуваємо до центру острова"""
    p = Vector(p)
    for _ in range(200):
        i, j = cell(p)
        if not BL[j * N + i] and HL[j * N + i] > 1.4: return p
        p = p * 0.985
    return p
MOVES = [(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), (2, 1), (1, 2), (-1, 2), (-2, 1), (-2, -1), (-1, -2), (1, -2), (2, -1)]
MOVES = [(di, dj, STEP * math.hypot(di, dj)) for di, dj in MOVES]
def astar(p0, p1, gmax, near_pen):
    (i0, j0), (i1, j1) = cell(p0), cell(p1); s0, s1 = j0 * N + i0, j1 * N + i1
    INF = float('inf'); G = [INF] * (N * N); PR = [-1] * (N * N); G[s0] = 0.0
    hp = [(0.0, 0.0, s0)]
    while hp:
        f, gc, s = heapq.heappop(hp)
        if s == s1: break
        if gc > G[s]: continue
        i, j = s % N, s // N; hc = HL[s]; rv0 = RV[s]
        for di, dj, L in MOVES:
            ni, nj = i + di, j + dj
            if ni < 0 or nj < 0 or ni >= N or nj >= N: continue
            t = nj * N + ni
            if BL[t] and t != s1: continue
            if abs(di) + abs(dj) == 3 and (BL[(j + dj // 2 if abs(dj) == 2 else j) * N + (i + di // 2 if abs(di) == 2 else i)] or BL[(j + (dj > 0) - (dj < 0)) * N + i + (di > 0) - (di < 0)]): continue
            if RV[t] or rv0: c = L * 31.0                                        # русло: дорого, тож міст — один і впоперек
            else:
                gr = abs(HL[t] - hc) / L; ex = gr - gmax
                c = L * (1.0 + (500.0 * ex * ex if ex > 0 else 0.0) + 2.5 * SL[t] * SL[t])
            if near_pen and RN[t] < 8.0: c += L * near_pen
            ng = gc + c
            if ng < G[t]:
                G[t] = ng; PR[t] = s; heapq.heappush(hp, (ng + STEP * math.hypot(ni - i1, nj - j1), ng, t))
    path = []; s = s1
    while s != -1: path.append(wpt(s % N, s // N)); s = PR[s]
    path.reverse(); path[0] = Vector(p0); path[-1] = Vector(p1); return path
def seg_ok(a, b, orig):
    n = max(1, int((b - a).length / 2.0))
    for k in range(n + 1):
        i, j = cell(a.lerp(b, k / n))
        if BL[j * N + i]: return False
    d = b - a; L2 = max(d.length_squared, 1e-6)
    for q in orig:
        t = max(0.0, min(1.0, (q - a).dot(d) / L2))
        if (q - (a + d * t)).length > 5.0: return False
    return True
def pull(pts):
    """«натягнути нитку»: прибрати сходинки сітки, не відходячи від траси далі 5 м"""
    out = [pts[0]]; i = 0
    while i < len(pts) - 1:
        j = min(len(pts) - 1, i + 45)
        while j > i + 1 and not seg_ok(pts[i], pts[j], pts[i + 1:j]): j -= 1
        out.append(pts[j]); i = j
    return out
def dens(pts, step):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.ceil((b - a).length / step)))
        for k in range(1, n + 1): out.append(a.lerp(b, k / n))
    return out
def chaikin(pts, it):
    for _ in range(it):
        q = [pts[0]]
        for a, b in zip(pts, pts[1:]): q += [a.lerp(b, 0.25), a.lerp(b, 0.75)]
        q.append(pts[-1]); pts = q
    return pts
def resample(pts, step=2.0):
    out = [pts[0]]; acc = 0.0; k = 0; cur = pts[0]
    seg = [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    tot = sum((b - a).length for a, b in seg); n = max(1, int(round(tot / step))); st = tot / n; need = st
    for a, b in seg:
        L = (b - a).length; pos = 0.0
        while L - pos >= need - 1e-9:
            pos += need; out.append(a.lerp(b, pos / max(L, 1e-9))); need = st
        need -= (L - pos)
    if (out[-1] - pts[-1]).length > 0.3: out.append(pts[-1])
    else: out[-1] = pts[-1]
    return out
def river_cross(path):
    idx = [k for k, q in enumerate(path) if samp(D_riv, q.x, q.y) < WR + 1.0]
    if not idx: return None
    c = path[idx[len(idx) // 2]]
    m = min(range(len(RIVER)), key=lambda m_: (RIVER[m_] - c).length_squared)
    t_ = (RIVER[min(m + 4, len(RIVER) - 1)] - RIVER[max(m - 4, 0)]).normalized(); n_ = Vector((-t_.y, t_.x)); c = RIVER[m]
    if (path[0] - c).dot(n_) < 0: n_ = -n_
    return land(c + n_ * 38.0), land(c - n_ * 38.0)
def bez_tail(seg, tan, D):
    """останні ~D м траси — одна кубічна крива, що входить у ціль уздовж tan (ворота, вулиця)"""
    pts_ = dens(seg, 2.0); acc_ = 0.0; k = len(pts_) - 1
    while k > 1 and acc_ < D: acc_ += (pts_[k] - pts_[k - 1]).length; k -= 1
    P0 = pts_[k]; d_ = (pts_[k + 1] - pts_[max(k - 3, 0)]).normalized(); T_ = pts_[-1]; L_ = (T_ - P0).length * 0.42
    P1, P2 = P0 + d_ * L_, T_ - tan * L_; nb = max(4, int((T_ - P0).length / 3.0))
    tail = [P0 * ((1 - u) ** 3) + P1 * (3 * u * (1 - u) ** 2) + P2 * (3 * u * u * (1 - u)) + T_ * (u ** 3) for u in (j / nb for j in range(nb + 1))]
    return pts_[:k] + tail
def chain(parts, gmax=0.07, near_pen=0.0):
    """parts: ('S', [точки]) — пряма ділянка (вулиця), ('R', ціль) — траса від кінця попередньої до цілі"""
    pts = []
    for part in parts:
        kind, val = part[0], part[1]; tan = Vector(part[2]).normalized() if len(part) > 2 else None
        if kind == 'S': seg = dens([Vector(p) for p in val], 6.0)
        else:
            raw = astar(pts[-1], Vector(val), gmax, near_pen); rc = river_cross(raw)
            if rc:                                                        # річку — прямо й упоперек, під міст
                A_, B_ = rc
                T_ = Vector(val)
                if tan is not None and (T_ - B_).length < 160.0:          # від мосту до цілі — одна плавна крива (кубічна Безьє)
                    d_ = (B_ - A_).normalized(); L_ = (T_ - B_).length * 0.42; P1, P2 = B_ + d_ * L_, T_ - tan * L_
                    nb = max(4, int((T_ - B_).length / 3.0))
                    tail = [B_ * ((1 - u) ** 3) + P1 * (3 * u * (1 - u) ** 2) + P2 * (3 * u * u * (1 - u)) + T_ * (u ** 3) for u in (k / nb for k in range(nb + 1))]
                else: tail = pull(astar(B_, T_, gmax, near_pen))
                seg = pull(astar(pts[-1], A_, gmax, near_pen)) + dens([A_, B_], 6.0)[1:] + tail[1:]
            else:
                seg = pull(raw)                                            # рідкі вершини траси → згладжування дає широкі плавні повороти
                if tan is not None: seg = bez_tail(seg, tan, 170.0)
        pts += seg if not pts else seg[1:]
    return resample(chaikin(pts, 3), 2.0)
roads = []; RSTY = []      # (лінія, ширина, 'A'/'D'), стиль: main / sec / street / lane / dirt
def add_road(ln, w, t, sty):
    roads.append((ln, w, t)); RSTY.append(sty)
    Dk = dfield([ln], 12.0).reshape(-1).tolist()
    for q_ in range(N * N):
        if Dk[q_] < RN[q_]: RN[q_] = Dk[q_]
BASE_GATE_OUT = Vector(bxy(0, -WALL_H[1] - 34)); BASE_GATE_IN = Vector(bxy(0, -WALL_H[1] + 24))
FARM_YARD = land(FR(6, -52)); PORT_YARD = land(Vector(PORT) + Vector((52, 18)))
# асфальт: траса Вербівка → Озерне → частина (крізь головні вулиці обох)
add_road(chain([('S', [VF(-105, 0), VF(105, 0)]), ('R', TF(-88, -55), (math.cos(TH_T), math.sin(TH_T)))], 0.06), 7.5, 'A', 'main')   # від мосту — плавно в нижню вулицю
add_road(chain([('S', [TF(-82, 0), TF(125, 0)]), ('R', BASE_GATE_OUT, BASE_GATE_IN - BASE_GATE_OUT), ('S', [BASE_GATE_OUT, BASE_GATE_IN])], 0.06), 7.5, 'A', 'main')
# порт → поперечна вулиця містечка
add_road(chain([('S', [PORT_YARD, PORT_YARD + Vector((0, 8))]), ('R', TF(0, -110)), ('S', [TF(0, -110), TF(0, 0)])], 0.06), 7.0, 'A', 'main')
# Вербівка → колгосп
add_road(chain([('S', [VF(35, 0), VF(35, 40)]), ('R', FARM_YARD)], 0.07, 4.0), 6.5, 'A', 'sec')
# вулиці Озерного: квартали навколо головної
for pts_ in ([TF(-88, -55), TF(82, -55)], [TF(-82, 55), TF(82, 55)],   # кути кварталу — спільна точка двох вулиць: зовнішній кут виходить дугою
              [TF(-82, -55), TF(-82, 55)], [TF(82, -55), TF(82, 55)], [TF(0, 0), TF(0, 55)]):
    add_road(resample(dens(pts_, 6.0), 2.0), 6.0, 'A', 'street')
# провулок Вербівки
add_road(resample(dens([VF(-45, -60), VF(-45, 70)], 6.0), 2.0), 5.0, 'A', 'lane')
# ґрунтові: кар'єр, серпантин на гору, озеро, береги, хутори
for parts in ([('S', [VF(-45, -60), VF(-45, -66)]), ('R', land(Vector(QUARRY) + Vector((82, 14))))],
              [('S', [FARM_YARD, FARM_YARD + Vector((-6, 0))]), ('R', land(Vector(PEAK) + Vector((16, -12))))],
              [('S', [TF(125, 0), TF(131, 0)]), ('R', land(Vector((325.0, -189.0)))), ('R', land(Vector((415.0, -181.0))))],
              [('S', [PORT_YARD, PORT_YARD + Vector((6, 0))]), ('R', land((40.0, -430.0)))],
              [('S', [TF(0, 55), TF(0, 61)]), ('R', land((60.0, 330.0))), ('R', land((175.0, 430.0)))],
              [('S', [VF(-105, 0), VF(-111, 0)]), ('R', land((-420.0, 40.0))), ('R', land((-330.0, 180.0)))],
              [('S', [FARM_YARD, FARM_YARD + Vector((0, -6))]), ('R', land((-60.0, 380.0)))]):
    add_road(chain(parts, 0.11, 6.0), 4.2, 'D', 'dirt')
def prof_of(ln):
    z = np.array([samp(h, q.x, q.y) for q in ln])
    for _ in range(3): z = np.convolve(np.pad(z, 12, mode='edge'), np.ones(25) / 25, mode='valid')
    rv = np.array([samp(D_riv, q.x, q.y) for q in ln])
    z = np.where(rv < WR + 14.0, np.maximum(z, 1.7), z); z = np.maximum(z, 0.9)
    return z
profs = [prof_of(ln) for (ln, w, t) in roads]
# мости: над прольотом (±20 м) профіль рівний на висоті настилу, далі — плавний з'їзд на 28 м
BRIDGE_AT = []
for ri, (ln, w, t) in enumerate(roads):
    inr = [k for k, q in enumerate(ln) if samp(D_riv, q.x, q.y) < WR + 1.0]
    if not inr: continue
    groups = [[inr[0]]]
    for k in inr[1:]:
        if k - groups[-1][-1] > 3: groups.append([k])
        else: groups[-1].append(k)
    pz = profs[ri]
    for gp in groups:
        kc = gp[len(gp) // 2]; a0, a1 = max(kc - 10, 0), min(kc + 10, len(ln) - 1)
        zc = max(float(pz[a0]), float(pz[a1]), 1.7)
        for k in range(len(ln)):
            d_ = abs(k - kc)
            if d_ <= 10: pz[k] = zc
            elif d_ <= 24: tt = (d_ - 10) / 14.0; tt = tt * tt * (3 - 2 * tt); pz[k] = zc * (1 - tt) + pz[k] * tt
        BRIDGE_AT.append((ri, kc, zc))
D_rd, Z_rd = dfield([r[0] for r in roads], 24.0, profs)
W_rd = np.zeros((N, N)); D_rdT = np.full((N, N), 99.0)
for ri, (ln, w, t) in enumerate(roads):
    Dk = dfield([ln], 24.0); m = Dk < D_rdT; D_rdT = np.where(m, Dk, D_rdT); W_rd = np.where(m, w, W_rd)
k_ = sstep(W_rd / 2 + 9.0, W_rd / 2 + 1.5, D_rd) * (D_riv > WR + 1.0)
h = h * (1 - k_) + Z_rd * k_
print('pads…')
# ── забудова: ділянки вздовж доріг ───────────────────────────
DIMS = {'L_Bhouse1': (8.9, 7.1), 'L_Bhouse2': (9.9, 9.6), 'L_Bhouse3': (10.1, 10.0), 'L_Bapart': (30.5, 14.0), 'L_Bshop': (13.6, 11.4),
        'L_Bwarehouse': (28.8, 16.8), 'L_Bhangar': (23.0, 31.5), 'L_Bbarracks': (26.5, 10.0), 'L_Bbarn': (17.0, 11.0), 'L_Bsilo': (8.8, 4.8),
        'L_Bwtower': (6.0, 6.0), 'L_Bchurch': (21.0, 8.6), 'L_Bwatch': (4.0, 4.0), 'L_Bradio': (4.6, 4.6), 'L_Bgarage': (14.5, 7.0), 'L_Bshed': (4.5, 4.0),
        'L_Bcont_r': (6.1, 2.5), 'L_Bcont_b': (6.1, 2.5), 'L_Bcont_g': (6.1, 2.5), 'L_Bcont_y': (6.1, 2.5), 'L_Bcar': (4.3, 1.9)}
EXT = json.load(open(os.path.join(ROOT, 'blender', 'bigmap_ext.json')))     # моделі зі Sketchfab (bigmap_ext.glb, CREDITS.md)
for k_e, v_e in EXT.items(): DIMS[k_e] = (v_e[0] + 0.4, v_e[1] + 0.4)
rects = []   # (cx, cy, hl, hw, a)
def rect_hit(a, b):
    """перетин двох повернутих прямокутників (теорема про роздільну вісь)"""
    def axes(r): return [(math.cos(r[4]), math.sin(r[4])), (-math.sin(r[4]), math.cos(r[4]))]
    def proj(r, ax):
        c = r[0] * ax[0] + r[1] * ax[1]; e = abs(r[2] * (math.cos(r[4]) * ax[0] + math.sin(r[4]) * ax[1])) + abs(r[3] * (-math.sin(r[4]) * ax[0] + math.cos(r[4]) * ax[1]))
        return c - e, c + e
    for ax in axes(a) + axes(b):
        a0, a1 = proj(a, ax); b0, b1 = proj(b, ax)
        if a1 < b0 or b1 < a0: return False
    return True
def rect_pts(r, pad=0.0):
    ca, sa = math.cos(r[4]), math.sin(r[4]); out = []
    for u in (-1, -0.5, 0, 0.5, 1):
        for v in (-1, 0, 1):
            lx = u * (r[2] + pad); ly = v * (r[3] + pad); out.append((r[0] + lx * ca - ly * sa, r[1] + lx * sa + ly * ca))
    return out
def lot_ok(r):
    if any(rect_hit(r, q) for q in rects): return False
    for (x, y) in rect_pts(r, 1.0):
        if abs(x) > E - 40 or abs(y) > E - 40: return False
        if samp(D_rdT, x, y) < samp(W_rd, x, y) / 2 + 1.6: return False
        if samp(D_riv, x, y) < WR + 5.0 or samp(h, x, y) < 0.9: return False
    hs = [samp(h, x, y) for (x, y) in rect_pts(r)]
    return max(hs) - min(hs) < 3.5
pads = []    # (rect, z)
place = []; foot = []
def put(proto, x, y, rot=0.0, sc=1.0, z=None, dz=0.0, solid=True, r=None):
    zz = (samp(h, x, y) if z is None else z) + dz
    place.append([proto, round(x, 2), round(zz, 2), round(-y, 2), round(rot % math.tau, 3), round(sc, 3)])
    rr = r if r is not None else ((MODELS[proto][2] or 0) * sc if proto in MODELS else (0.36 * math.hypot(*EXT[proto][:2]) * sc if proto in EXT else 0.6 * sc))
    if solid and rr > 0.35: foot.append([round(x, 1), round(-y, 1), round(rr, 2)])
def building(proto, x, y, a, pad_extra=0.0, force=False):
    L, W = DIMS[proto]; r = (x, y, L / 2 + 0.6 + pad_extra, W / 2 + 0.6 + pad_extra, a)
    if not force and not lot_ok(r): return False
    rects.append(r)
    z = float(np.mean([samp(h, px, py) for (px, py) in rect_pts(r)]))
    pads.append((r, z)); put(proto, x, y, a, 1.0, z=z); return True
def face_to(dx, dy): return math.atan2(dx, -dy)          # куди дивиться фасад (−y моделі)
def lots(ln, w, models, spacing, region, side_set=(-1, 1), setback=3.0, prob=1.0, jitter=3.0):
    acc = 0.0; k = 1
    while k < len(ln) - 1:
        q = ln[k]
        if region(q.x, q.y):
            t = (ln[min(k + 1, len(ln) - 1)] - ln[max(k - 1, 0)]).normalized(); nrm = Vector((-t.y, t.x))
            for sd in side_set:
                if RNG.random() > prob: continue
                pr = RNG.choice(models); L, W = DIMS[pr]
                off = w / 2 + setback + W / 2 + RNG.random() * jitter; c = q + nrm * sd * off
                building(pr, c.x, c.y, face_to(-nrm.x * sd, -nrm.y * sd))
        k += max(1, int(spacing / 2.0))
inside = lambda c, R: (lambda x, y: (x - c[0]) ** 2 + (y - c[1]) ** 2 < R * R)
# містечко Озерне
town_lines = [r for r in roads if r[2] == 'A' and any(math.hypot(q.x - TOWN[0], q.y - TOWN[1]) < 120 for q in r[0][::10])]
for ln, w, t in town_lines:
    lots(ln, w, ['S_panel5', 'S_panel5', 'L_Bapart', 'L_Bhouse3', 'L_Bshop', 'S_panel5', 'L_Bgarage'], 16.0, inside(TOWN, 95.0), prob=0.95)
for ln, w, t in town_lines:
    lots(ln, w, ['L_Bhouse1', 'S_ruhouse1', 'L_Bhouse3', 'S_factory', 'S_brickstore', 'L_Bgarage', 'L_Bshed', 'S_vilhouse'], 18.0, lambda x, y: 95 ** 2 <= (x - TOWN[0]) ** 2 + (y - TOWN[1]) ** 2 < 150 ** 2, prob=0.8)
# село Вербівка + церква
for (u_, v_, a_) in ((-10, 17, TH_V), (10, -17, TH_V + math.pi), (70, 17, TH_V)):
    c_ = VF(u_, v_)
    if building('L_Bchurch', c_.x, c_.y, a_): break
vil_lines = [r for r in roads if any(math.hypot(q.x - VIL[0], q.y - VIL[1]) < 110 for q in r[0][::10])]
for ln, w, t in vil_lines:
    lots(ln, w, ['S_ruhouse1', 'S_ruhouse2', 'S_vilhouse', 'L_Bhouse1', 'L_Bhouse2', 'S_ruhouse2', 'S_barn'], 24.0, inside(VIL, 120.0), prob=0.85, setback=6.0, jitter=5.0)
# колгосп
for (dx, dy, pr, a) in ((0, 0, 'L_Bbarn', 0.3), (28, 8, 'S_barn', 0.3 + math.pi / 2), (14, -26, 'L_Bsilo', 0.3), (-26, -14, 'L_Bwarehouse', 0.3), (40, -22, 'L_Bshed', 0.3), (-8, 30, 'L_Bhouse2', 0.3 + math.pi), (46, 26, 'L_Bwtower', 0.0)):
    ca, sa = math.cos(0.3), math.sin(0.3); building(pr, FARM[0] + dx * ca - dy * sa, FARM[1] + dx * sa + dy * ca, a, force=True)
# військова частина: ангари, казарми, вежі, бетонний паркан
for (dx, dy, pr, a) in ((-45, 30, 'S_hangar', BA), (-10, 30, 'L_Bhangar', BA), (28, 30, 'S_hangar', BA), (-38, -22, 'L_Bbarracks', BA), (-38, -45, 'L_Bbarracks', BA),
                        (22, -30, 'L_Bwarehouse', BA), (55, -40, 'L_Bwtower', 0.0), (58, 8, 'L_Bgarage', BA + math.pi / 2)):
    building(pr, *bxy(dx, dy), a, force=True)
BREACH = {0: [-49.0], 1: [-38.0, 31.0], 2: [21.0], 3: [-26.0]}                           # пролами (уздовж сторони, м): зайти можна не лише через ворота (власник 2026-12-10)
for side in range(4):                                                                    # панелі 4 м упритул одна до одної
    half_ = WALL_H[0] if side in (0, 1) else WALL_H[1]; n_w = int(round(2 * half_ / 4.0)); st_w = 2 * half_ / n_w
    for k in range(n_w):
        u_ = -half_ + st_w * (k + 0.5)
        if side == 0 and abs(u_) < 7.0: continue                                         # ворота на півдні (до дороги)
        if any(abs(u_ - b_) < st_w for b_ in BREACH[side]): continue                     # пролом: дві панелі повалено
        if side in (0, 1): dx, dy, a = u_, (-WALL_H[1] if side == 0 else WALL_H[1]), BA
        else: dx, dy, a = (-WALL_H[0] if side == 2 else WALL_H[0]), u_, BA + math.pi / 2
        x, y = bxy(dx, dy); put('L_Bwall', x, y, a, st_w / 4.0, z=27.0, r=1.8)
for side, bl_ in BREACH.items():
    for b_ in bl_:
        if side in (0, 1): dx, dy, a = b_, (-WALL_H[1] if side == 0 else WALL_H[1]), BA + (0.0 if side == 0 else math.pi)
        else: dx, dy, a = (-WALL_H[0] if side == 2 else WALL_H[0]), b_, BA + (-math.pi / 2 if side == 2 else math.pi / 2)
        put('L_Bwall_dn', *bxy(dx, dy), a, 1.0, z=27.0, solid=False)
for (dx, dy) in ((-WALL_H[0], -WALL_H[1]), (WALL_H[0], -WALL_H[1]), (WALL_H[0], WALL_H[1]), (-WALL_H[0], WALL_H[1])):
    put('L_Bwatch', *bxy(dx * 0.97, dy * 0.97), BA + 0.78, 1.0, z=27.0)
for (dx, dy, a) in ((-6, -WALL_H[1] - 6, 0.0), (6, -WALL_H[1] - 6, 0.0), (0, -WALL_H[1] + 8, 1.57)): put('L_Bbarrier', *bxy(dx, dy), BA + a, 1.0)
for (dx, dy, a) in ((5, -8, 0.3), (12, -4, 2.1), (-8, 4, 1.0), (40, -5, 0.5), (-60, 0, 1.6)): put('L_Bsandbag', *bxy(dx, dy), BA + a, 1.0, z=27.0)
for (dx, dy, pr, a, sc_) in ((8, 0, 'L_Btank', 0.6, 1.0), (-12, 8, 'L_Btank', 2.2, 1.0), (36, 2, 'L_Bcar', 1.0, 1.0), (-62, -10, 'T_watertank', 0.0, 1.3)):
    put(pr, *bxy(dx, dy), BA + a, sc_, z=27.0)
for k in range(8):
    pr = ['L_Bcont_g', 'L_Bcont_g', 'L_Bcont_y', 'L_Bcont_r'][k % 4]; x, y = bxy(48 + (k // 4) * 3.0, -8 + (k % 4) * 7.2)
    put(pr, x, y, BA + math.pi / 2, 1.0, z=27.0)
# порт: склади, контейнери, пірс
for (dx, dy, pr) in ((-62, 30, 'S_brickstore'), (-12, 34, 'L_Bwarehouse'), (25, 30, 'S_factory')): building(pr, PORT[0] + dx, PORT[1] + dy, face_to(0, -1) if pr[0] == 'L' else 0.0, force=True)
for i in range(6):
    for j in range(4):
        x = PORT[0] - 55 + i * 7.0; y = PORT[1] - 4 + j * 3.0
        if samp(h, x, y) < 1.2: continue
        pr = RNG.choice(['L_Bcont_r', 'L_Bcont_b', 'L_Bcont_g', 'L_Bcont_y']); z0 = samp(h, x, y)
        put(pr, x, y, math.pi / 2, 1.0, z=z0)
        if RNG.random() < 0.45: put(RNG.choice(['L_Bcont_r', 'L_Bcont_b', 'L_Bcont_y']), x, y, math.pi / 2, 1.0, z=z0 + 2.6, solid=False)
        rects.append((x, y, 1.6, 3.4, math.pi / 2))
shore = None
for t in range(0, 400):
    yy_ = PORT[1] - 10 - t * 0.5
    if samp(h, PORT[0] + 20, yy_) < 0.2: shore = (PORT[0] + 20, yy_); break
if shore: put('L_pier_c', shore[0], shore[1] - 15.0, math.pi / 2, 1.0, z=1.3, r=0.0, solid=False)
# кар'єр, радіовежа, табір біля озера
building('L_Bshed', QUARRY[0] + 70.0, QUARRY[1] + 30.0, face_to(-1, 0)); building('L_Bwarehouse', QUARRY[0] + 85.0, QUARRY[1] - 10.0, face_to(-1, 0))
for k in range(3): put('L_Bcar', QUARRY[0] + 60 + k * 6.0, QUARRY[1] + 12.0, 0.3 + k, 1.0)
building('L_Bradio', PEAK[0], PEAK[1], 0.0, force=True); building('L_Bshed', PEAK[0] + 9.0, PEAK[1] - 3.0, face_to(1, 0), force=True)
for (dx, dy) in ((-34, -46), (-8, -60), (22, -55)):
    building(RNG.choice(['L_Bhouse2', 'L_Bshed', 'L_Bhouse1']), LAKE[0] + dx, LAKE[1] + dy, face_to(0, 1))
# поодинокі хутори вздовж ґрунтових доріг
for ln, w, t in roads:
    if t != 'D': continue
    lots(ln, w, ['S_ruhouse1', 'S_ruhouse2', 'L_Bhouse2', 'L_Bshed', 'S_barn', 'S_vilhouse'], 70.0, lambda x, y: True, prob=0.35, setback=5.0, jitter=8.0)
# покинуті машини на дорогах
for ln, w, t in roads:
    for k in range(40, len(ln) - 40, 90):
        if RNG.random() < 0.3:
            q = ln[k]; tg = (ln[k + 1] - ln[k - 1]).normalized(); nrm = Vector((-tg.y, tg.x)); c = q + nrm * (w / 2 + 1.5) * RNG.choice([-1, 1])
            r = (c.x, c.y, 2.3, 1.1, math.atan2(tg.y, tg.x))
            if not any(rect_hit(r, q2) for q2 in rects): rects.append(r); put(RNG.choice(['L_Bcar', 'S_car1']), c.x, c.y, math.atan2(tg.y, tg.x) + (math.pi / 2 if False else 0.0) + RNG.uniform(-0.3, 0.3), 1.0)
print('buildings', len(pads))
# вирівнювання під будинками
for (r, z) in pads:
    ca, sa = math.cos(r[4]), math.sin(r[4]); pad = 3.5
    i0 = max(0, int((r[0] - r[2] - r[3] - pad - 4 + E) / STEP)); i1 = min(N, int((r[0] + r[2] + r[3] + pad + 4 + E) / STEP) + 2)
    j0 = max(0, int((r[1] - r[2] - r[3] - pad - 4 + E) / STEP)); j1 = min(N, int((r[1] + r[2] + r[3] + pad + 4 + E) / STEP) + 2)
    sx_ = XX[j0:j1, i0:i1] - r[0]; sy_ = YY[j0:j1, i0:i1] - r[1]
    lx = np.abs(sx_ * ca + sy_ * sa) - r[2]; ly = np.abs(-sx_ * sa + sy_ * ca) - r[3]
    dd = np.hypot(np.maximum(lx, 0), np.maximum(ly, 0)) + np.minimum(np.maximum(lx, ly), 0)
    kk = sstep(pad, 0.0, dd)
    h[j0:j1, i0:i1] = h[j0:j1, i0:i1] * (1 - kk) + (z - 0.05) * kk
# майданчики будинків не мають горбити полотно: під дорогою й тротуаром рельєф знову лягає на профіль дороги (рівний поперек)
k_ = sstep(W_rd / 2 + 4.2, W_rd / 2 + 2.6, D_rd) * (D_riv > WR + 1.0)
h = h * (1 - k_) + Z_rd * k_
# мости — де дорога перетинає русло
bridges = []; BRG = []
for (ri, kc, zc) in BRIDGE_AT:
    ln = roads[ri][0]; q = ln[kc]; tg = (ln[min(kc + 3, len(ln) - 1)] - ln[max(kc - 3, 0)]).normalized()
    put('L_bridge_c', q.x, q.y, math.atan2(tg.y, tg.x), 1.0, z=zc, r=0.0, solid=False); bridges.append((q.x, q.y)); BRG.append((q.x, q.y, math.atan2(tg.y, tg.x), zc))
print('bridges', len(bridges))
# легке згладжування (дороги/плато лишаються)
hp = np.pad(h, 1, mode='edge'); hb = sum(hp[1 + dj:N + 1 + dj, 1 + di:N + 1 + di] for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9.0
keep = np.maximum(k_, 0.0)
h = h * (0.55 + 0.45 * keep) + hb * (0.45 - 0.45 * keep)
for (bx_, by_, ba_, bz_) in BRG:                                           # під мостом земля нижче настилу (береги не вилазять крізь нього)
    lx_ = (XX - bx_) * math.cos(ba_) + (YY - by_) * math.sin(ba_); ly_ = -(XX - bx_) * math.sin(ba_) + (YY - by_) * math.cos(ba_)
    m_ = (np.abs(lx_) < 19.7) & (np.abs(ly_) < 7.0)
    h = np.where(m_, np.minimum(h, bz_ - 0.35), h)
gy, gx = np.gradient(h, STEP); slope = np.hypot(gx, gy)
print('h', float(h.min()), float(h.max()), 'land', float((h > 0.2).mean()))

# ── поля ──
fields = []   # (cx, cy, hl, hw, a, kind)
for c, n_, R_ in ((FARM, 9, 230.0), (VIL, 7, 200.0), ((10.0, -300.0), 4, 120.0), ((200.0, 120.0), 4, 110.0)):
    tries = 0
    while n_ > 0 and tries < 400:
        tries += 1; a = RNG.uniform(0, math.tau); rr = RNG.uniform(60, R_); x = c[0] + rr * math.cos(a); y = c[1] + rr * math.sin(a)
        hl, hw = RNG.uniform(30, 60), RNG.uniform(22, 40); ang = RNG.uniform(-0.5, 0.5) + (0.3 if c is FARM else 0.0)
        r = (x, y, hl, hw, ang)
        ok = all(samp(D_rdT, px, py) > samp(W_rd, px, py) / 2 + 3 and samp(D_riv, px, py) > WR + 12 and samp(slope, px, py) < 0.22 and samp(h, px, py) > 1.5 for (px, py) in rect_pts(r))
        if ok and not any(rect_hit(r, q) for q in rects) and not any(rect_hit(r, f[:5]) for f in fields):
            fields.append(r + (RNG.choice(['wheat', 'wheat', 'plow', 'green', 'wheat']),)); n_ -= 1
F_mask = np.zeros((N, N)); F_kind = np.zeros((N, N))
for (x, y, hl, hw, a, kd) in fields:
    ca, sa = math.cos(a), math.sin(a); sx_ = XX - x; sy_ = YY - y
    lx = np.abs(sx_ * ca + sy_ * sa) - hl; ly = np.abs(-sx_ * sa + sy_ * ca) - hw
    dd = np.maximum(lx, ly) + 2.0 * n_edge
    m = sstep(2.0, -3.0, dd); F_mask = np.maximum(F_mask, m); F_kind = np.where(m > 0.5, {'wheat': 1, 'plow': 2, 'green': 3}[kd], F_kind)

# ── кольори й ваги текстур ──
def C3(c): return np.array(lin(c), dtype=np.float64)
def mixa(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
col = np.empty((N, N, 3)); col[:] = C3('#66743d')
col = mixa(col, C3('#7f7f47'), np.clip(n_col * 0.9 + 0.2, 0, 1) * 0.7)        # суха трава
col = mixa(col, C3('#4f6033'), np.clip(-n_col * 0.9 + 0.1, 0, 1) * 0.6)       # соковита
col = col * (1 + 0.06 * n_hi[..., None])
rq_ = dist(QUARRY)
forest_bias = 0.18 * sstep(-100.0, 300.0, YY) + 0.25 * np.exp(-(rm / 200.0) ** 2) - 0.12 * sstep(-150.0, -400.0, YY)
far_from = np.minimum.reduce([dist(TOWN) - 170.0, dist(VIL) - 130.0, dist(FARM) - 120.0, dist(BASE) - 115.0, dist(PORT) - 110.0, rq_ - 95.0, rl - R_LAKE - 10.0])
w_forest = sstep(-0.06, 0.16, n_for + forest_bias) * sstep(0.0, 30.0, far_from) * (1 - F_mask) * sstep(WR + 6.0, WR + 20.0, D_riv) * sstep(1.4, 3.0, h)
w_forest = w_forest * sstep(W_rd / 2 + 2.0, W_rd / 2 + 10.0, D_rdT)
col = mixa(col, C3('#454a2c'), w_forest * 0.85)
fw = (F_kind == 1) * F_mask; fp = (F_kind == 2) * F_mask; fg = (F_kind == 3) * F_mask
col = mixa(col, C3('#b49a52'), fw * 0.95); col = mixa(col, C3('#6a5641'), fp * 0.95); col = mixa(col, C3('#58772f'), fg * 0.9)
# ґрунт: ґрунтові дороги, узбіччя, двори, частина, порт
road_d = np.zeros((N, N))
for ri, (ln, w, t) in enumerate(roads):
    Dk = dfield([ln], 12.0); road_d = np.maximum(road_d, sstep(w / 2 + (2.6 if t == 'A' else 1.6), w / 2 + (0.6 if t == 'A' else 0.0), Dk + 0.6 * n_edge))
w_dirt = np.maximum(road_d * 0.9, fp * 0.95)
yard = np.zeros((N, N))
for (r, z) in pads:
    yard = np.maximum(yard, sstep(9.0, 2.0, np.hypot(XX - r[0], YY - r[1]) - max(r[2], r[3]) + 3.0 * n_edge))
yard = np.maximum(yard, sstep(125.0, 105.0, dist(BASE) + 6.0 * n_mid) * 0.7)
yard = np.maximum(yard, sstep(110.0, 80.0, dist(PORT)) * (h > 1.0) * 0.85)
w_dirt = np.maximum(w_dirt, yard * 0.75)
col = mixa(col, C3('#7d7565'), yard * 0.7)
col = mixa(col, C3('#77644a'), road_d * 0.9)
# береги, пісок, скелі
w_sand = sstep(1.9, 0.9, h + 0.2 * n_hi) * (D_riv > WR + 6.0) + sstep(1.4, 0.6, h) * (D_riv <= WR + 6.0) * 0.6
w_sand = np.clip(w_sand, 0, 1)
col = mixa(col, C3('#a99a72'), w_sand); col = mixa(col, C3('#7b6e55'), sstep(0.4, -0.6, h)); col = mixa(col, C3('#8a7f63'), sstep(-0.8, -3.0, h))
w_rock = np.clip(np.maximum(sstep(0.55, 0.95, slope), sstep(95.0, 70.0, rq_ + 4.0 * n_mid) * 0.95), 0, 1)
w_rock = np.maximum(w_rock, sstep(48.0, 62.0, h + 6.0 * n_hi) * 0.8)
col = mixa(col, mixa(np.broadcast_to(C3('#6f6a60'), col.shape).copy(), C3('#8d877a'), np.clip(n_hi * 0.8 + 0.4, 0, 1)), w_rock)
col = np.clip(col, 0, 1)

# ── меш рельєфу ──
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
SC = bpy.context.scene; SC.name = 'BR_BigMap'
TERR = bpy.data.collections.new('BR_BigMap'); SC.collection.children.link(TERR)
me = bpy.data.meshes.new('BR_Terrain')
verts = [(float(XX[j, i]), float(YY[j, i]), float(h[j, i])) for j in range(N) for i in range(N)]
faces = []
for j in range(N - 1):
    for i in range(N - 1):
        a_, b_, c_, d_ = j * N + i, j * N + i + 1, (j + 1) * N + i + 1, (j + 1) * N + i
        # діагональ — уздовж меншого перепаду (рівніші схили під дорогами)
        if abs(h[j, i] - h[j + 1, i + 1]) <= abs(h[j, i + 1] - h[j + 1, i]): faces += [(a_, b_, c_), (a_, c_, d_)]
        else: faces += [(a_, b_, d_), (b_, c_, d_)]
me.from_pydata(verts, [], faces); me.update()
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
ca.data.foreach_set('color', np.concatenate([col.reshape(-1, 3), np.ones((N * N, 1))], axis=1).astype(np.float32).reshape(-1))
me.color_attributes.active_color = ca
_li = np.empty(len(me.loops), dtype=np.int32); me.loops.foreach_get('vertex_index', _li)
for _nm, _a, _b in (('W_rock_sand', w_rock, w_sand), ('W_dirt_snow', w_dirt, np.zeros_like(w_rock)), ('W_forest', w_forest * 0.95, np.zeros_like(w_rock))):
    _uv = me.uv_layers.new(name=_nm)
    _uv.data.foreach_set('uv', np.stack([np.clip(_a, 0, 1).reshape(-1)[_li], 1.0 - np.clip(_b, 0, 1).reshape(-1)[_li]], axis=1).astype(np.float32).reshape(-1))
for poly in me.polygons: poly.use_smooth = True
TM = bpy.data.materials.new('BR_TerrainMat'); TM.use_nodes = True
_tb = next(n for n in TM.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); _ta = TM.node_tree.nodes.new('ShaderNodeVertexColor'); _ta.layer_name = 'Col'
TM.node_tree.links.new(_ta.outputs['Color'], _tb.inputs['Base Color'])
me.materials.append(TM)
terrain = bpy.data.objects.new('BR_Terrain', me); TERR.objects.link(terrain)

# ── дороги-стрічки: один прототип у світових координатах ──
# асфальт: гравійне узбіччя → полотно (латки різного відтінку) → крайові й осьова лінії; у містечку — бордюр і тротуар;
# ґрунтовка: дві колії, трав'янистий горбик посередині, витоптані краї. На перехрестях узбіччя/лінії другорядної дороги не малюються.
class GeoUp(Geo):
    """стрічки на землі: Geo.obj орієнтує пласкі шматки за сусідами й на окремих плитках помиляється — тут усі грані дивляться вгору"""
    def obj(s_, name, coll):
        o = Geo.obj(s_, name, coll); bm_ = bmesh.new(); bm_.from_mesh(o.data); bm_.normal_update()
        for f_ in bm_.faces:
            if f_.normal.z < 0: f_.normal_flip()
        bm_.to_mesh(o.data); bm_.free(); return o
RD = GeoUp()
ZOFF = {'main': 0.15, 'sec': 0.13, 'street': 0.11, 'lane': 0.10, 'dirt': 0.06}
RANK = {'main': 4, 'sec': 3, 'street': 2, 'lane': 1, 'dirt': 0}
KD_R = KDTree(sum(len(r[0]) for r in roads))
_rid = []
for ri, (ln, w, t) in enumerate(roads):
    for q in ln: KD_R.insert((q.x, q.y, 0.0), len(_rid)); _rid.append(ri)
KD_R.balance()
def near_other(ri, q, extra):
    """точка q дороги ri — на полотні іншої дороги (перехрестя/примикання)? повертає ранг найстаршої такої"""
    best = -1
    for (_co, idx, d_) in KD_R.find_range((q.x, q.y, 0.0), 14.0):
        rj = _rid[idx]
        if rj == ri: continue
        if d_ < roads[rj][1] / 2 + extra: best = max(best, RANK[RSTY[rj]])
    return best
C_ASPH = [lin('#5b5b58'), lin('#535351'), lin('#62625d'), lin('#4d4d4b')]
C_SHLD = lin('#7a7261'); C_LINE = lin('#c9c7bd'); C_CURB = lin('#9a978e'); C_WALK = lin('#8e8b83')
C_RUT = lin('#6a5843'); C_DIRT = lin('#7c6c55'); C_HUMP = lin('#6b6a44'); C_EDGE = lin('#6f7046')
def tz(q): return samp(h, q[0], q[1])
for ri, ((ln, w, t), pz) in enumerate(zip(roads, profs)):
    sty = RSTY[ri]; zo = ZOFF[sty] + (0.004 * (ri % 4) if sty in ('street', 'lane') else 0.0)
    n_ = len(ln)
    nrm = []
    for k in range(n_):
        tg = ln[min(k + 1, n_ - 1)] - ln[max(k - 1, 0)]; tg = tg.normalized() if tg.length > 1e-6 else Vector((1, 0)); nrm.append(Vector((-tg.y, tg.x)))
    def zr(k, off):
        q = ln[k] + nrm[k] * off
        z_ = max(tz(q), float(pz[k])) if samp(D_riv, q.x, q.y) < WR + 1.5 else tz(q)
        for (bx_, by_, ba_, bz_) in BRG:                                   # біля мосту — не нижче настилу
            if math.hypot(q.x - bx_, q.y - by_) < 25.0: z_ = max(z_, bz_ - 0.1)
        return z_ + zo
    def strip(k, o0, o1, col_, tex_, dz0=0.0, dz1=0.0, terr0=False, terr1=False, acc0=0.0):
        a0 = ln[k] + nrm[k] * o0; b0 = ln[k] + nrm[k] * o1; a1 = ln[k + 1] + nrm[k + 1] * o0; b1 = ln[k + 1] + nrm[k + 1] * o1
        za0 = (tz(a0) + 0.03 if terr0 else zr(k, o0)) + dz0; zb0 = (tz(b0) + 0.03 if terr1 else zr(k, o1)) + dz1
        za1 = (tz(a1) + 0.03 if terr0 else zr(k + 1, o0)) + dz0; zb1 = (tz(b1) + 0.03 if terr1 else zr(k + 1, o1)) + dz1
        T_ = TEXT[tex_]; L_ = (ln[k + 1] - ln[k]).length; v0 = acc0 / T_; v1 = (acc0 + L_) / T_
        RD.add([(a0.x, a0.y, za0), (b0.x, b0.y, zb0), (b1.x, b1.y, zb1), (a1.x, a1.y, za1)], [(0, 1, 2, 3)], col_, None, jit=0.0, tex=tex_,
               uvs=[[(o0 / T_, v0), (o1 / T_, v0), (o1 / T_, v1), (o0 / T_, v1)]])
    def wall(k, o, z0a, z0b, z1a, z1b, col_, tex_):
        """вертикальна смужка (бордюр) уздовж o: від висот z0 до z1"""
        a0 = ln[k] + nrm[k] * o; a1 = ln[k + 1] + nrm[k + 1] * o
        RD.add([(a0.x, a0.y, z0a), (a1.x, a1.y, z0b), (a1.x, a1.y, z1b), (a0.x, a0.y, z1a)], [(0, 1, 2, 3)], col_, None, jit=0.0, tex=tex_)
    def astrip(k, col_, acc_):
        """полотно асфальту — чотири смуги впоперек: кожна лягає на рельєф, тож земля не випирає посеред дороги"""
        for m_ in range(4): strip(k, -w / 2 + w * m_ / 4, -w / 2 + w * (m_ + 1) / 4, col_, 'asphalt', acc0=acc_)
    acc = 0.0
    for k in range(n_ - 1):
        q = ln[k].lerp(ln[k + 1], 0.5); L_ = (ln[k + 1] - ln[k]).length
        if any(math.hypot(q.x - bx_, q.y - by_) < 19.6 for (bx_, by_) in bridges): acc += L_; continue     # тут міст
        wet = samp(D_riv, q.x, q.y) < WR + 8.0
        on_big = near_other(ri, q, 1.5)                                   # ми на полотні старшої/рівної дороги
        if on_big > RANK[sty] or (on_big == RANK[sty] and sty != 'main'):
            if t == 'A': astrip(k, C_ASPH[0], acc)
            acc += L_; continue
        junction = near_other(ri, q, w / 2 + 3.0) >= 0                    # біля перехрестя — без ліній і узбіч
        bare = junction or wet
        if t == 'A':
            ca_ = C_ASPH[0]                                         # один відтінок на всю дорогу: «латки» по відрізках згори читались поперечними смугами (власник 2026-12-10)
            astrip(k, ca_, acc)
            town = math.hypot(q.x - TOWN[0], q.y - TOWN[1]) < 108.0 and sty in ('main', 'street')
            vil = math.hypot(q.x - VIL[0], q.y - VIL[1]) < 112.0 and sty in ('main', 'lane')
            if not bare:
                for sd in (-1, 1):
                    o_in, o_out = sd * w / 2, sd * (w / 2 + 2.2)
                    if town: pass                                          # тротуар містечка — суцільний, див. «тротуари Озерного»
                    else:                                                  # гравійне узбіччя, що сходить на землю
                        o_out = sd * (w / 2 + (1.4 if sty != 'lane' else 0.9))
                        (strip(k, o_in, o_out, C_SHLD, 'dirt', dz0=-0.03, terr1=True, acc0=acc) if sd > 0 else
                         strip(k, o_out, o_in, C_SHLD, 'dirt', dz1=-0.03, terr0=True, acc0=acc))
                lz = 0.012
                if sty in ('main', 'sec') and not town and not vil:       # суцільні крайові
                    for sd in (-1, 1):
                        o0 = sd * (w / 2 - 0.45); o1 = sd * (w / 2 - 0.3)
                        strip(k, min(o0, o1), max(o0, o1), C_LINE, 'flat', dz0=lz, dz1=lz, acc0=acc)
                if sty in ('main', 'sec') and int((acc + L_ / 2) / 4.0) % 3 == 0:  # осьова: 4 м штрих, 8 м пропуск
                    strip(k, -0.07, 0.07, C_LINE, 'flat', dz0=lz, dz1=lz, acc0=acc)
        else:
            if junction and near_other(ri, q, w / 2 + 0.5) >= 1:          # ґрунтовка виходить на асфальт — без колій
                strip(k, -w / 2, w / 2, C_DIRT, 'dirt', acc0=acc); acc += L_; continue
            hw_ = w / 2
            prof = [(-hw_ - 0.7, -hw_ + 0.2, C_EDGE, 'grass', True, False), (-hw_ + 0.2, -1.35, C_DIRT, 'dirt', False, False),
                    (-1.35, -0.45, C_RUT, 'dirt', False, False), (-0.45, 0.45, C_HUMP, 'grass', False, False), (0.45, 1.35, C_RUT, 'dirt', False, False),
                    (1.35, hw_ - 0.2, C_DIRT, 'dirt', False, False), (hw_ - 0.2, hw_ + 0.7, C_EDGE, 'grass', False, True)]
            for (o0, o1, c_, tx_, t0, t1) in prof:
                dz = 0.03 if c_ is C_HUMP else (-0.02 if c_ is C_RUT else 0.0)
                strip(k, o0, o1, c_, tx_, dz0=dz, dz1=dz, terr0=t0, terr1=t1, acc0=acc)
        acc += L_
# ── тротуари Озерного: суцільна смуга довкола ВСЬОГО асфальту містечка; кути кварталів заокруглені (радіус SW_R) ──
# поле відстаней до асфальту на сітці 0.5 м (в осях вулиць) → «відкриття» кварталів радіусом SW_R → смуга 0…SW_W за бордюром.
# Там, де заокруглення зрізало кут кварталу, докладається асфальт.
print('sidewalks…')
SW_W, SW_R, SW_H, SW_RAD, SW_G, SW_E, SW_O = 2.2, 3.5, 0.14, 108.0, 0.5, 118.0, 0.13
_rpk = []
for (ln_, w_, t_) in roads: _rpk.extend(range(len(ln_)))
_ct, _st = math.cos(TH_T), math.sin(TH_T)
def t2w(a_, b_): return (TOWN[0] + a_ * _ct - b_ * _st, TOWN[1] + a_ * _st + b_ * _ct)
def seg_d(px_, py_, a_, b_):
    ex, ey = b_.x - a_.x, b_.y - a_.y; l2 = ex * ex + ey * ey
    u_ = 0.0 if l2 < 1e-12 else max(0.0, min(1.0, ((px_ - a_.x) * ex + (py_ - a_.y) * ey) / l2))
    return math.hypot(px_ - a_.x - ex * u_, py_ - a_.y - ey * u_)
def road_d(px_, py_):
    """(відстань до краю асфальту, до краю ґрунтовки, до краю намальованої стрічки асфальту); від'ємна — на полотні.
    Стрічка закінчується рівним зрізом, а поле відстаней — півколом: різницю (зовнішні кути вулиць) докладає блок нижче"""
    dA = dD = dS = 40.0
    near = KD_R.find_n((px_, py_, 0.0), 10)
    if not near or near[0][2] > 16.0: return dA, dD, dS
    seen_ = set()
    for (_co, idx, _d) in near:
        ri_ = _rid[idx]; k_ = _rpk[idx]; ln_, w_, t_ = roads[ri_]
        for k2 in (k_ - 1, k_):
            if k2 < 0 or k2 >= len(ln_) - 1 or (ri_, k2) in seen_: continue
            seen_.add((ri_, k2)); a_ = ln_[k2]; b_ = ln_[k2 + 1]; d_ = seg_d(px_, py_, a_, b_) - w_ / 2
            if t_ == 'A':
                dA = min(dA, d_)
                ex, ey = b_.x - a_.x, b_.y - a_.y; l_ = max(math.hypot(ex, ey), 1e-6); al = ((px_ - a_.x) * ex + (py_ - a_.y) * ey) / l_
                pr = abs((px_ - a_.x) * ey - (py_ - a_.y) * ex) / l_                # прямокутник відрізка: впоперек і вздовж
                dS = min(dS, max(pr - w_ / 2, -al, al - l_))
            else: dD = min(dD, d_)
    return dA, dD, dS
SWN = int(2 * SW_E / SW_G) + 1
sw_c = [-SW_E + SW_O + k * SW_G for k in range(SWN)]
sw_dA = np.full((SWN, SWN), 40.0); sw_dD = np.full((SWN, SWN), 40.0); sw_dS = np.full((SWN, SWN), 40.0)
for j_ in range(SWN):
    for i_ in range(SWN):
        if sw_c[i_] ** 2 + sw_c[j_] ** 2 > (SW_E - 1.0) ** 2: continue
        sw_dA[j_, i_], sw_dD[j_, i_], sw_dS[j_, i_] = road_d(*t2w(sw_c[i_], sw_c[j_]))
# контур «квартал, відступлений на SW_R» → відстань до нього дає заокруглений край
_cp = []; _e = sw_dA - SW_R
for j_ in range(SWN - 1):
    for i_ in range(SWN - 1):
        v0 = _e[j_, i_]
        for (dj, di) in ((0, 1), (1, 0)):
            v1 = _e[j_ + dj, i_ + di]
            if (v0 > 0) != (v1 > 0):
                u_ = v0 / (v0 - v1); _cp.append((sw_c[i_] + di * SW_G * u_, sw_c[j_] + dj * SW_G * u_, 0.0))
KD_C = KDTree(len(_cp))
for k_, q_ in enumerate(_cp): KD_C.insert(q_, k_)
KD_C.balance()
sw_f = sw_dA.copy()
for j_ in range(SWN):
    for i_ in range(SWN):
        if sw_dA[j_, i_] < SW_R and sw_dA[j_, i_] > -3.0: sw_f[j_, i_] = SW_R - KD_C.find((sw_c[i_], sw_c[j_], 0.0))[2]
def sw_clip(P_, ai, thr, sgn):
    """лишає частину многокутника, де sgn*(атрибут ai − thr) ≥ 0; вершини — кортежі (a, b, f, d, dd, g)"""
    out_ = []
    for k_ in range(len(P_)):
        u0 = P_[k_]; u1 = P_[(k_ + 1) % len(P_)]; s0 = sgn * (u0[ai] - thr); s1 = sgn * (u1[ai] - thr)
        if s0 >= 0: out_.append(u0)
        if (s0 >= 0) != (s1 >= 0):
            t_ = s0 / (s0 - s1); nv = [u0[m] + (u1[m] - u0[m]) * t_ for m in range(6)]; nv[ai] = thr; out_.append(tuple(nv))
    return out_
def sw_area(P_): return 0.5 * abs(sum(P_[k_][0] * P_[(k_ + 1) % len(P_)][1] - P_[(k_ + 1) % len(P_)][0] * P_[k_][1] for k_ in range(len(P_))))
SW_Z = 0.13 + SW_H; n_sw = 0; T_P = TEXT['paving']
for j_ in range(0, SWN - 2, 2):
    for i_ in range(0, SWN - 2, 2):
        cs = [(i_, j_), (i_ + 2, j_), (i_ + 2, j_ + 2), (i_, j_ + 2)]
        fv = [sw_f[b_, a_] for (a_, b_) in cs]
        if min(fv) > SW_W or max(sw_c[a_] ** 2 + sw_c[b_] ** 2 for (a_, b_) in cs) > (SW_E - 5.0) ** 2: continue
        dv = [sw_dS[b_, a_] for (a_, b_) in cs]
        cell_ = [(sw_c[a_], sw_c[b_], sw_f[b_, a_], sw_dS[b_, a_], sw_dD[b_, a_], SW_RAD - math.hypot(sw_c[a_], sw_c[b_])) for (a_, b_) in cs]
        if max(fv) > 0:                                                            # тротуарна плитка + бордюри
            P_ = sw_clip(sw_clip(sw_clip(cell_, 2, 0.0, 1), 2, SW_W, -1), 5, 0.0, 1)   # ґрунтовки тротуар не розривають: вони починаються за ним
            if len(P_) >= 3 and sw_area(P_) > 0.004:
                W_ = [t2w(u_[0], u_[1]) for u_ in P_]; Z_ = [samp(h, x_, y_) for (x_, y_) in W_]
                RD.add([(W_[k_][0], W_[k_][1], Z_[k_] + SW_Z) for k_ in range(len(P_))], [tuple(range(len(P_)))], C_WALK, None, jit=0.0, tex='paving',
                       uvs=[[(u_[0] / T_P, u_[1] / T_P) for u_ in P_]])
                n_sw += 1
                for k_ in range(len(P_)):
                    k2 = (k_ + 1) % len(P_); u0 = P_[k_]; u1 = P_[k2]
                    inner = u0[2] == 0.0 and u1[2] == 0.0
                    if not (inner or (u0[2] == SW_W and u1[2] == SW_W) or (u0[5] == 0.0 and u1[5] == 0.0)): continue
                    lo = 0.03 if inner else -0.08
                    RD.add([(W_[k_][0], W_[k_][1], Z_[k_] + lo), (W_[k2][0], W_[k2][1], Z_[k2] + lo), (W_[k2][0], W_[k2][1], Z_[k2] + SW_Z), (W_[k_][0], W_[k_][1], Z_[k_] + SW_Z)],
                           [(0, 1, 2, 3)], C_CURB, None, jit=0.0, tex='concrete')
        if any(dv[k_] > 0.03 and fv[k_] < -0.03 for k_ in range(4)):                # зрізаний кут кварталу / зовнішній кут вулиць — асфальт там, де стрічки не накрили
            P_ = sw_clip(sw_clip(sw_clip(cell_, 2, 0.0, -1), 3, -0.12, 1), 5, -4.0, 1)
            if len(P_) >= 3 and sw_area(P_) > 0.004:
                W_ = [t2w(u_[0], u_[1]) for u_ in P_]
                RD.add([(x_, y_, samp(h, x_, y_) + 0.16) for (x_, y_) in W_], [tuple(range(len(P_)))], C_ASPH[0], None, jit=0.0, tex='asphalt')
print('sidewalk cells', n_sw)
MODELS['L_Broads'] = (RD, 'none', None)
place.append(['L_Broads', 0.0, 0.0, 0.0, 0.0, 1.0])
# електростовпи вздовж головних доріг
for (ln, w, t) in roads[:3]:
    for k in range(10, len(ln) - 10, 18):
        q = ln[k]; tg = (ln[k + 1] - ln[k - 1]).normalized(); nr = Vector((-tg.y, tg.x)); c = q + nr * (w / 2 + 3.0)
        if samp(D_riv, c.x, c.y) > WR + 3 and samp(h, c.x, c.y) > 0.8 and samp(D_rdT, c.x, c.y) > samp(W_rd, c.x, c.y) / 2 + 2.0 and not any(rect_hit((c.x, c.y, 0.4, 0.4, 0), r) for r in rects):
            put('L_Bpole', c.x, c.y, math.atan2(tg.y, tg.x), 1.0, r=0.3)

# ── рослинність ──
print('vegetation…')
occ = {}
def occ_free(x, y, r):
    cx, cy = int(x // 8), int(y // 8)
    for a in range(cx - 2, cx + 3):
        for b in range(cy - 2, cy + 3):
            for (ox, oy, orr) in occ.get((a, b), ()):
                if (ox - x) ** 2 + (oy - y) ** 2 < (orr + r) ** 2: return False
    return True
def occ_add(x, y, r): occ.setdefault((int(x // 8), int(y // 8)), []).append((x, y, r))
for (r, z) in pads: occ_add(r[0], r[1], math.hypot(r[2], r[3]) + 2.0)
for (x, y, hl, hw, a) in rects: occ_add(x, y, math.hypot(hl, hw) + 1.0)
for b in bridges: occ_add(b[0], b[1], 22.0)
def blocked(x, y, pad=0.0):
    if samp(D_rdT, x, y) < samp(W_rd, x, y) / 2 + 2.5 + pad: return True
    if samp(D_riv, x, y) < WR + 3.0 or samp(h, x, y) < 1.1: return True
    if samp(F_mask, x, y) > 0.3: return True
    if (x - BASE[0]) ** 2 + (y - BASE[1]) ** 2 < 80 ** 2: return True
    return False
cnt = {}
PH_DIMS = json.load(open(os.path.join(ROOT, 'blender', 'br_phkit.json')))
def prad(pr, sc):
    if pr in MODELS: return (MODELS[pr][2] or 0) * sc
    d_ = PH_DIMS.get(pr); return 0.36 * math.hypot(d_[0], d_[1]) * sc if d_ else 0.5 * sc
def plant(pr, x, y, sc, rr, solid=True):
    if not occ_free(x, y, rr): return False
    put(pr, x, y, RNG.uniform(0, math.tau), sc, dz=-0.08, r=prad(pr, sc) if solid else 0.0, solid=solid); occ_add(x, y, rr); cnt[pr] = cnt.get(pr, 0) + 1; return True
G = 6.5
for gx_ in np.arange(-E + 30, E - 30, G):
    for gy_ in np.arange(-E + 30, E - 30, G):
        x = float(gx_ + RNG.uniform(-G * 0.45, G * 0.45)); y = float(gy_ + RNG.uniform(-G * 0.45, G * 0.45))
        if blocked(x, y): continue
        wf = samp(w_forest, x, y); hh = samp(h, x, y)
        if wf > 0.3 and RNG.random() < 0.35 + 0.6 * wf:
            north = (y > 60) or math.hypot(x - MOUNT[0], y - MOUNT[1]) < 260
            if north or RNG.random() < 0.55:
                pr = RNG.choice(['L_pine_t1', 'L_pine_t1', 'L_pine_t2', 'L_pine_t3', 'L_pine_t4'])
            else:
                pr = RNG.choice(['L_tree_oak1', 'L_tree_oak2', 'L_birch_m', 'L_birch_m', 'L_pine_t2'])
            plant(pr, x, y, RNG.uniform(0.85, 1.2), 2.6)
        elif wf < 0.1 and RNG.random() < 0.012 and samp(slope, x, y) < 0.5:
            plant(RNG.choice(['L_tree_oak1', 'L_birch_m', 'L_tree_oak2', 'L_pine_t4']), x, y, RNG.uniform(0.9, 1.25), 3.0)
# посадки вздовж полів (лісосмуги)
for (x, y, hl, hw, a, kd) in fields:
    ca_, sa_ = math.cos(a), math.sin(a)
    if RNG.random() < 0.6:
        for k in range(int(hl * 2 / 7)):
            lx = -hl + 3.5 + k * 7.0; ly = hw + 5.0
            px, py = x + lx * ca_ - ly * sa_, y + lx * sa_ + ly * ca_
            if not blocked(px, py, -1.0): plant(RNG.choice(['L_birch_m', 'L_tree_oak2', 'L_birch_m']), px, py, RNG.uniform(0.9, 1.2), 2.4)
    if kd == 'wheat':
        for k in range(RNG.randint(4, 12)):
            lx = RNG.uniform(-hl + 4, hl - 4); ly = RNG.uniform(-hw + 4, hw - 4)
            put('L_hay_r', x + lx * ca_ - ly * sa_, y + lx * sa_ + ly * ca_, RNG.uniform(0, math.tau), 1.0)
# кущі, трава, каміння
def scatter(n, fn, tries=30):
    k = 0; t = 0
    while k < n and t < n * tries:
        t += 1; x = RNG.uniform(-E + 30, E - 30); y = RNG.uniform(-E + 30, E - 30); res = fn(x, y)
        if res and plant(*res): k += 1
def f_bush(x, y):
    if blocked(x, y, -0.8) or samp(slope, x, y) > 0.7: return None
    wf = samp(w_forest, x, y)
    if wf < 0.15 and RNG.random() > 0.35: return None
    return (RNG.choice(['L_bush_m1', 'L_bush_m2']), x, y, RNG.uniform(0.8, 1.4), 0.9, False)
scatter(3200, f_bush)
def f_grass(x, y):
    if blocked(x, y, -1.5) or samp(slope, x, y) > 0.6 or samp(w_forest, x, y) > 0.5: return None
    return ('L_grass_m', x, y, RNG.uniform(0.9, 1.6), 0.3, False)
scatter(9000, f_grass)
def f_rock(x, y):
    hh = samp(h, x, y)
    if blocked(x, y) or hh < 1.5: return None
    nearq = math.hypot(x - QUARRY[0], y - QUARRY[1]) < 85; mt = math.hypot(x - MOUNT[0], y - MOUNT[1]) < 230 and hh > 25
    if not (nearq or mt or RNG.random() < 0.12): return None
    pr = RNG.choice(['R_boulder1', 'R_boulder2', 'R_rock1', 'R_rock2', 'R_stone1', 'R_rock1'] + (['R_cliff1'] if mt else []))
    return (pr, x, y, RNG.uniform(0.8, 1.6) if not pr.startswith('R_cliff') else RNG.uniform(0.8, 1.2), 2.5, True)
scatter(520, f_rock)
def f_stump(x, y):
    if blocked(x, y) or samp(w_forest, x, y) < 0.4: return None
    return (RNG.choice(['R_stump1', 'L_log', 'R_stump1']), x, y, RNG.uniform(0.9, 1.3), 1.2, True)
scatter(300, f_stump)
print('PLACED', len(place), 'foot', len(foot), cnt)

# ── запис ──
hh_out = [int(round(float(h[N - 1 - j, i]) * 100)) for j in range(N) for i in range(N)]   # рядок j → three z = −E + j*STEP
used = sorted({p_[0] for p_ in place if p_[0] in MODELS})
kinds = {n: MODELS[n][1] for n in used if MODELS[n][1] != 'none'}
kinds.update({k_e: 'wall' for k_e in EXT if any(p_[0] == k_e for p_ in place)})
kinds.update({'R_boulder1': 'rock', 'R_boulder2': 'rock', 'R_cliff1': 'rock', 'R_rock1': 'low', 'R_rock2': 'low', 'R_stone1': 'low', 'R_stump1': 'low'})
sway = [n for n in used if n.startswith(('L_tree', 'L_pine', 'L_birch', 'L_bush', 'L_grass', 'L_fern'))]
POI = [('Озерне', TOWN), ('Вербівка', VIL), ('Колгосп', FARM), ('Військова частина', BASE), ('Порт', PORT), ("Кар'єр", QUARRY), ('Лиса гора', PEAK), ('Озеро', LAKE)]
data = dict(v=5, ground=['L_Broads'], cell=CELL, half=HALF, e=E, step=STEP, n=N, h=hh_out, place=place, foot=foot, kinds=kinds, sway=sway, spin={}, bob=[],
            poi=dict(smoke=[], fires=[], lamps=[], names=[[n_, round(c[0], 1), round(samp(h, *c) + 3, 1), round(-c[1], 1)] for n_, c in POI],
                     peak=[PEAK[0], round(float(h.max()), 2), -PEAK[1]]))
json.dump(data, open(os.path.join(OUT, 'bigmap.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
print('JSON', os.path.getsize(os.path.join(OUT, 'bigmap.json')))
mat_of('flat')
KIT = bpy.data.collections.new('BR_BigKit'); SC.collection.children.link(KIT)
for name in used: MODELS[name][0].obj('K_' + name, KIT)
print('KIT', len(used), {n: sum(len(f) - 2 for f in MODELS[n][0].f) for n in used})
def export(objs, name):
    bpy.context.view_layer.update()
    for o in SC.objects: o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_apply=True)
    print('GLB', name, os.path.getsize(os.path.join(OUT, name)))
export([terrain], 'bigmap.glb')
export(list(KIT.objects), 'bigmap_kit.glb')
for i, o in enumerate(KIT.objects): o.location = (-700 + (i % 10) * 40, 700 + (i // 10) * 40, 0)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, 'blender', 'br_bigmap.blend'))

# карта-ескіз (scratch)
if ARGS:
    K = 3; img = np.zeros((N * K, N * K, 4)); img[..., 3] = 1
    cc = col.copy(); cc[h < 0.1] = lin('#2d5a78')
    img[..., :3] = np.repeat(np.repeat(cc, K, axis=0), K, axis=1)
    def dot(x, y, r, c):
        ci = int((x + E) / STEP * K); cj = int((y + E) / STEP * K)
        img[max(0, cj - r):cj + r + 1, max(0, ci - r):ci + r + 1, :3] = c
    for pl in place:
        n_ = pl[0]; x, y = pl[1], -pl[3]
        if n_.startswith(('L_grass', 'L_bush', 'L_Broads', 'R_')): continue
        if n_ in MODELS and MODELS[n_][1] == 'tree': dot(x, y, 0, (0.02, 0.07, 0.02))
        elif n_.startswith(('L_B', 'L_bridge', 'L_pier', 'S_')): dot(x, y, 2, (0.8, 0.1, 0.05) if n_[0] == 'L' else (0.1, 0.3, 0.9))
    for (ln, w, t) in roads:
        for q in ln[::2]: dot(q.x, q.y, 0, (0.08, 0.08, 0.08) if t == 'A' else (0.35, 0.25, 0.12))
    im = bpy.data.images.new('bigmap', N * K, N * K, alpha=False); im.pixels.foreach_set(img.astype(np.float32).reshape(-1))
    im.filepath_raw = os.path.join(ARGS[0], 'bigmap.png'); im.file_format = 'PNG'; im.save()
    print('MAP saved')
