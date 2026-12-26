# br3_hands_view.py — перегляд рухів рук (br3): смуги кадрів очима нагрудної камери, готові картинки, кадри для відео.
#   bash …/br3/bl.sh blender/br3_hands_view.py strip <вихід.png> --clips reload,walk [--n 12] [--w 480] [--cam lens|left|right|top] [--fr 0,5,9]
#   bash …/br3/bl.sh blender/br3_hands_view.py shot <вихід.png> --clips idle --fr 0 --w 1600 [--bg кадр_рушія.jpg]
#   bash …/br3/bl.sh blender/br3_hands_view.py film <тека> --list idle:0-9,reload,fire --w 1280 [--bg …] [--part 0/2]      (кадри f_0000.png; далі ffmpeg)
# --bg кладе руки поверх готового знімка нашої карти (сонце --az, розмиття тла --blur).
# Рухи бере з clips.pkl (python blender/br3_hands_anim.py clips). Камера: звичайна, 90° по горизонталі (--hfov 80|90|103); --lens body — стара нагрудна з викривленням SPEC 3.4.
import sys, os, math, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from br3_handlib import *
import br3_hands as BH, br3_hands_anim as HA, br3_hands_props as PR
import bpy
ARGS = BH.ARGS; opt = BH.opt; P = HA.P
FOV = float(opt('hfov', 90)); LENS = {'hip': (math.tan(math.radians(FOV / 2)), 0.), 'aim': (.601, 0.), 'body': (.900, .233)}      # звичайний вид, як у PUBG: 90° по горизонталі без викривлення (рішення власника, TEAM.md); body — стара нагрудна камера

def tex_gun():   # матеріал автомата з його готових текстур (беремо найновіші)
    g = HA.GUN; s = next((q for q in ('2048', '1024') if os.path.exists('%s/rifle_col_%s.png' % (g, q))), None)
    if not s: return HA.gun_mat()
    m = bpy.data.materials.get('guntex')
    if m: return m
    m = bpy.data.materials.new('guntex'); m.use_nodes = True; nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); N = nt.nodes.new; L = nt.links.new
    def im(n, lin): t = N('ShaderNodeTexImage'); t.image = bpy.data.images.load('%s/rifle_%s_%s.png' % (g, n, s)); t.image.colorspace_settings.name = 'Non-Color' if lin else 'sRGB'; return t
    c, r, n = im('col', 0), im('orm', 1), im('nrm', 1); sp = N('ShaderNodeSeparateColor'); L(r.outputs[0], sp.inputs[0]); L(c.outputs[0], bs.inputs['Base Color']); L(sp.outputs[1], bs.inputs['Roughness']); L(sp.outputs[2], bs.inputs['Metallic']); nm = N('ShaderNodeNormalMap'); L(n.outputs[0], nm.inputs['Color']); L(nm.outputs[0], bs.inputs['Normal']); return m

class Show:   # сцена: руки + автомат + предмети; pose(кліп, кадр)
    def __init__(s, light='game', az=230):
        BH.clear(); s.ns = {}; exec(open(BH.LOOK, encoding='utf-8').read(), s.ns)
        if light == 'studio': s.ns['studio']()
        else: s.ns['game'](az)
        s.R, s.L = HA.Low('R'), HA.Low('L'); s.mat = BH.arm_mat(); s.gm = tex_gun(); s.C = pickle.load(open(P(opt('pkl', 'clips.pkl')), 'rb')); s.g = {}
        for q in HA.GP: V, T, U, N = HA.gun_mesh(q); s.g[q] = HA.add_mesh('g_' + q, V, T, U, N, s.gm)
        s.pr = PR.bpy_items(not opt('bg')); s.tmp = []
        m = bpy.data.materials.new('floor'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.20, .17, .11, 1); b.inputs['Roughness'].default_value = 1; me = bpy.data.meshes.new('floor'); me.from_pydata([(-60, -60, -1.5), (60, -60, -1.5), (60, 60, -1.5), (-60, 60, -1.5)], [], [(0, 1, 2, 3)]); me.materials.append(m); o = bpy.data.objects.new('floor', me); bpy.context.collection.objects.link(o); s.bg = None
        if opt('bg'):
            o.visible_camera = False; sc = bpy.context.scene; sc.render.film_transparent = True; sc.render.image_settings.color_mode = 'RGBA'; s.bg = opt('bg'); vs = sc.view_settings; print('вигляд', vs.view_transform, vs.look, vs.exposure); vs.exposure += float(opt('ev', .1))
            try: vs.look = opt('look', 'AgX - Medium High Contrast' if vs.view_transform == 'AgX' else 'Medium High Contrast')
            except TypeError as e: print(e)
    def pose(s, nm, f):
        from mathutils import Matrix
        for o in s.tmp: me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
        c = s.C[nm]; G = c['G']; f = int(min(max(f, 0), c['n'] - 1)); s.tmp = [s.R.mesh(G['armR'][f].astype(float), s.mat), s.L.mesh(G['armL'][f].astype(float), s.mat)]
        def put(o, M): M = np.array(M, float); M[:3, 3] *= .001; o.matrix_world = Matrix(M.tolist())
        for q, o in s.g.items(): k = q if q in G else 'mag' if q == 'mag_round' else 'gun'; put(o, G[k][f])
        for q, o in s.pr.items():
            on = 'p_' + q in G and not np.isnan(G['p_' + q][f]).any(); o.hide_render = not on
            if on: put(o, G['p_' + q][f])
def camera(kind='hip', loc=(0, 0, 0), tgt=None, fov=None):   # -> об'єкт; для лінзи — із запасом на викривлення
    c = bpy.data.cameras.new('c'); c.sensor_fit = 'HORIZONTAL'; c.clip_start = .008; o = bpy.data.objects.new('c', c); bpy.context.collection.objects.link(o); o.location = loc
    from mathutils import Vector
    o.rotation_euler = (Vector(tgt or (0, 1, 0)) - Vector(loc if tgt else (0, 0, 0))).to_track_quat('-Z', 'Y').to_euler()
    if fov: c.angle = math.radians(fov)
    else: a, k = LENS[kind]; r = math.hypot(1, 9 / 16); c.angle = 2 * math.atan(a * (1 + k * r * r))
    bpy.context.scene.camera = o; return o
def warp(im, kind, w, h):   # пряма перспектива -> лінза
    a, k = LENS[kind]; H, W = im.shape[:2]; r = math.hypot(1, 9 / 16); full = a * (1 + k * r * r); X, Y = np.meshgrid((np.arange(w) + .5) / w * 2 - 1, ((np.arange(h) + .5) / h * 2 - 1) * h / w); s2 = X * X + Y * Y; f = a * (1 + k * s2) / full; u = (X * f + 1) / 2 * W - .5; v = (Y * f * W / H + 1) / 2 * H - .5
    u, v = np.clip(u, 0, W - 1.001), np.clip(v, 0, H - 1.001); i, j = u.astype(int), v.astype(int); p, q = (u - i)[..., None], (v - j)[..., None]; return (im[j, i] * (1 - p) + im[j, i + 1] * p) * (1 - q) + (im[j + 1, i] * (1 - p) + im[j + 1, i + 1] * p) * q
CAMS = {'left': ((-.75, .22, -.02), (.05, .42, -.17)), 'right': ((.95, .25, .0), (.05, .42, -.17)), 'top': ((.05, .25, .75), (.06, .42, -.15)), 'low': ((-.35, .75, -.55), (.05, .38, -.15)), 'far': ((-1.1, -.7, .25), (.1, .15, -.2))}
def render(path, w, h, samples):
    s = bpy.context.scene; s.cycles.samples = samples; s.render.resolution_x, s.render.resolution_y = w, h; s.render.resolution_percentage = 100; s.render.filepath = path; s.render.use_persistent_data = True; bpy.ops.render.render(write_still=True)
BG = {}
def over(im, w, h):   # RGBA-рендер поверх знімка карти
    if im.shape[2] < 4 or not opt('bg'): return im[..., :3]
    if (w, h) not in BG:
        b = loadall(opt('bg'))[..., :3]; Hh, Ww = b.shape[:2]; X, Y = np.meshgrid((np.arange(w) + .5) / w * Ww - .5, (np.arange(h) + .5) / h * Hh - .5); X, Y = np.clip(X, 0, Ww - 1.001), np.clip(Y, 0, Hh - 1.001); i, j = X.astype(int), Y.astype(int); p, q = (X - i)[..., None], (Y - j)[..., None]; b = (b[j, i] * (1 - p) + b[j, i + 1] * p) * (1 - q) + (b[j + 1, i] * (1 - p) + b[j + 1, i + 1] * p) * q
        sg = float(opt('blur', 2)) * w / 1600; r = max(1, int(sg * 2.5)); g = np.exp(-(np.arange(-r, r + 1) / max(sg, .3)) ** 2 / 2); g /= g.sum(); b = np.pad(b, ((r, r), (r, r), (0, 0)), 'edge'); b = sum(b[k:k + h] * v for k, v in enumerate(g)); b = sum(b[:, k:k + w] * v for k, v in enumerate(g)); BG[w, h] = b
    a = im[..., 3:4]; return im[..., :3] * 1. + BG[w, h] * (1 - a)
def loadall(path):   # файл -> (h, w, 4), верх зверху, 0..1 у sRGB
    im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color'; w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(h, w, 4)[::-1].astype(float)
def rgba(path): a = loadall(path); a[..., :3] *= a[..., 3:4]; return a      # колір множимо на прозорість, інакше навколо рук світла облямівка
def lens_a(nm, f):   # ширина лінзи: під час прицілювання плавно звужується
    a0, a1 = LENS['hip'][0], LENS['aim'][0]; u = 1 if nm in ('aim_idle', 'fire_aim') else min(max(f / 8, 0), 1) if nm == 'aim_in' else 1 - min(max(f / 8, 0), 1) if nm == 'aim_out' else 0; u = u * u * (3 - 2 * u); return math.exp(math.log(a0) * (1 - u) + math.log(a1) * u)
def st_film():
    sh = Show(opt('light', 'game'), float(opt('az', 230))); W = int(opt('w', 1280)); H_ = W * 9 // 16; D = ARGS[1]; os.makedirs(D, exist_ok=True); L = []; tmp = D + '/_t%d.png' % os.getpid(); smp = int(opt('s', 24))
    for q in opt('list').split(','):
        nm, _, r = q.partition(':'); n = sh.C[nm]['n']; a, b = (int(x) for x in r.split('-')) if r else (0, n - 1); L += [(nm, f) for f in range(a, b + 1)]
    k, m = (int(x) for x in opt('part', '0/1').split('/')); lo, hi = len(L) * k // m, len(L) * (k + 1) // m; st = int(opt('step', 1))
    for i in range(lo, hi, st):
        nm, f = L[i]; out = '%s/f_%04d.png' % (D, i // st)
        if os.path.exists(out) and not opt('again'): continue
        sh.pose(nm, f); LENS['cur'] = (lens_a(nm, f), 0.); o = camera('cur'); render(tmp, W, H_, smp); im = over(rgba(tmp), W, H_); bpy.data.objects.remove(o); png(out, im)
    os.path.exists(tmp) and os.remove(tmp); log('кадри', lo, hi, 'з', len(L))
def st_strip():
    sh = Show(opt('light', 'game'), float(opt('az', 230))); W = int(opt('w', 480)); H_ = W * 9 // 16; cam = opt('cam', 'lens'); smp = int(opt('s', 16)); rows = []; cols = int(opt('cols', 4)); tmp = P('_s_%d.png' % os.getpid())
    for nm in opt('clips').split(','):
        n = sh.C[nm]['n']; k = int(opt('n', 12)); fr = [float(x) for x in opt('fr').split(',')] if opt('fr') else list(np.unique(np.round(np.linspace(0, n - 1, min(k, n))).astype(int))); kind = opt('lens', 'aim' if nm in ('aim_idle', 'fire_aim') else 'hip'); ims = []
        for f in fr:
            sh.pose(nm, f); o = camera(kind) if cam == 'lens' else camera(loc=CAMS[cam][0], tgt=CAMS[cam][1], fov=float(opt('fov', 50))); render(tmp, int(W * 1.12) if cam == 'lens' else W, int(H_ * 1.12) if cam == 'lens' else H_, smp); im = rgba(tmp) if opt('bg') else BH.loadpx(tmp); bpy.data.objects.remove(o)
            im = warp(im, kind, W, H_) if cam == 'lens' else im; im = over(im, W, H_); q = max(4, W // 60); im = im.copy(); im[:q, :max(1, int(W * (f + 1) / n))] = (.9, .5, .1); ims.append(im)      # смужка вгорі = час
        while len(ims) % cols: ims.append(np.zeros_like(ims[0]))
        rows += [np.concatenate(ims[i:i + cols], 1) for i in range(0, len(ims), cols)]; log(nm, fr)
    png(ARGS[1], np.concatenate(rows, 0)); os.path.exists(tmp) and os.remove(tmp)
def st_shot():
    sh = Show(opt('light', 'game'), float(opt('az', 230))); W = int(opt('w', 1600)); H_ = W * 9 // 16; nm = opt('clips', 'idle'); kind = opt('lens', 'aim' if nm in ('aim_idle', 'fire_aim') else 'hip'); sh.pose(nm, float(opt('fr', 0))); camera(kind); f = P('_shot.png'); render(f, int(W * 1.3), int(H_ * 1.3), int(opt('s', 128))); png(ARGS[1], over(warp(rgba(f) if opt('bg') else BH.loadpx(f), kind, W, H_), W, H_))

if __name__ == '__main__':
    for st in ARGS[0].split('+'): globals()['st_' + st]()
    log('готово')
