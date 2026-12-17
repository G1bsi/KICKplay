# Обличчя бійця у прорізі балаклави: малюється з нуля (рельєф шкіри → світло, очі, брови, вії) → blender/src/own_face.png
#   python tools/br_face.py
# Кадр: x ±70 мм, z 1.640…1.710 м (вигляд спереду), 12 пікселів на міліметр, потім удвічі менше. Запікає його в атлас blender/br_fighter_hd.py.
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'blender', 'src', 'own_face.png')
K = 12; W, H = 140 * K, 70 * K; R = np.random.default_rng(11)
X, Z = np.meshgrid((np.arange(W) + .5) / K - 70, 70 - (np.arange(H) + .5) / K)             # мм; z — від 1.640 угору
EZ, EX = 31.0, 31.5                                                                        # центр ока
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def G(x, z, sx, sz): return np.exp(-(x / sx) ** 2 - (z / sz) ** 2)
def blur(a, mm):
    s = mm * K; q = int(s * 3); k = np.exp(-(np.arange(-q, q + 1) / s) ** 2 / 2); k /= k.sum()
    for ax in (0, 1):                                                                      # розмиття Гаусса через FFT по осі, з відбитими краями
        p = np.pad(a, [(q, q) if i == ax else (0, 0) for i in (0, 1)], 'edge'); n_ = p.shape[ax] + 2 * q; sh = [1, 1]; sh[ax] = -1
        a = np.take(np.fft.irfft(np.fft.rfft(p, n_, ax) * np.fft.rfft(k, n_).reshape(sh), n_, ax), range(2 * q, 2 * q + a.shape[ax]), ax)
    return a
def noise(mm, seed):
    r = np.random.default_rng(seed); a = r.random((int(H / K / mm) + 3, int(W / K / mm) + 3)).astype(np.float32); return np.asarray(Image.fromarray(a).resize((W, H), Image.BICUBIC))
def lum(c): return np.array(c, float) / 255
def over(a, c, t): return a * (1 - t[..., None]) + np.asarray(c) * t[..., None]
A = np.abs(X); U = A - EX                                                                  # U: −16 — внутрішній кут, +16 — зовнішній
t = np.clip((U + 15.5) / 31, 0, 1)
# повіки: примружений погляд, верхня рівна й важка, зовнішній кут трохи вище
up = EZ - 1.2 + 1.8 * t + 5.0 * np.sin(np.pi * t ** 0.82)
lo = EZ - 1.2 + 1.8 * t - 4.2 * np.sin(np.pi * t ** 1.15)
inx = (U > -15.5) & (U < 15.5)
eye = sm(0, .5, Z - lo) * sm(0, .5, up - Z) * inx
dU = np.where(inx, Z - up, 9.0)                                                            # над верхньою повікою
# ── рельєф шкіри, мм ──
h = 13 * G(X, Z - 34, 9.5, 60) + 5 * G(X, Z - 8, 12, 14)                                   # перенісся й спинка носа
h += 7.0 * np.exp(-((Z - (48 + .08 * U)) / 7.5) ** 2) * sm(66, 40, A) * (1 - .35 * G(X, 0 * Z, 7, 1))     # надбрівні дуги
h -= 7.5 * G(U + 13, Z - EZ - 3, 8, 11) + 3.5 * G(U, Z - EZ - 8, 17, 6)                    # очна западина
h += 5.0 * G(U - 1, Z - EZ, 15, 9.5)                                                       # опуклість ока
h += 4.0 * G(U - 8, Z - 6, 22, 11)                                                         # вилиця
crease = up + 3.6 + 1.2 * t; h -= 1.5 * np.exp(-((Z - crease) / .9) ** 2) * sm(-15, -9, U) * sm(19, 11, U)
h += 1.0 * np.exp(-((Z - up - 1.6) / 1.3) ** 2) * inx                                      # край верхньої повіки
h += .8 * np.exp(-((Z - lo + 1.2) / 1.0) ** 2) * inx
bag = lo - 5.2 - 1.0 * np.sin(np.pi * t); h -= .75 * np.exp(-((Z - bag) / 1.1) ** 2) * sm(-17, -10, U) * sm(14, 4, U)
for s in (-1, 1): h -= 1.3 * np.exp(-((X - s * (4.5 + (Z - 45) * .10)) / .9) ** 2) * sm(39, 44, Z) * sm(56, 49, Z)   # зморшки між бровами
for k in (-1, 0, 1): h -= .45 * np.exp(-((Z - (EZ + k * 3.2 + k * (U - 18) * .28)) / .6) ** 2) * sm(17, 20, U) * sm(30, 23, U)
h += .5 * (noise(5, 1) - .5) + .22 * (noise(1.2, 2) - .5) + .10 * (noise(.5, 3) - .5)
gz, gx = np.gradient(h, 1 / K); gz = -gz; n = np.stack([-gx, np.ones_like(h) * 1.15, -gz], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
L = np.array([-.30, .72, .62]); L /= np.linalg.norm(L); d = np.clip(n @ L, 0, 1)
cav = np.clip((h - blur(h, 5)) / 5, -1, 1)
# ── колір шкіри ──
c = np.broadcast_to(lum((186, 138, 110)), h.shape + (3,)).copy()
c = over(c, lum((172, 106, 86)), .55 * G(X, Z - 10, 13, 16) + .35 * G(U - 8, Z - 6, 20, 10)); c = over(c, lum((128, 78, 66)), .62 * G(U + 12, Z - EZ - 1, 8, 10) + .42 * G(U, Z - EZ, 22, 12))
c *= (1 + .10 * (noise(3, 5) - .5) + .10 * (noise(.7, 6) - .5))[..., None]
c *= (.34 + .86 * d)[..., None] * (1 + .50 * cav)[..., None]
Hh = np.array([-.22, .90, .38]); Hh /= np.linalg.norm(Hh); c += (.10 * np.clip(n @ Hh, 0, 1) ** 28)[..., None]
c *= (1 - .38 * sm(52, 69, Z))[..., None]                                                  # тінь від шолома
# ── око ──
bx, bz = X - np.sign(X) * (EX - .3), Z - (EZ + .7); rr = np.hypot(bx, bz); ang = np.arctan2(bz, bx); IR = 6.5
ball = np.broadcast_to(lum((206, 198, 190)), c.shape).copy(); ball = over(ball, lum((176, 112, 100)), .65 * sm(-9, -15, U) + .45 * sm(10, 15, U))
fib = .5 + .5 * np.sin(ang * 41 + 3 * np.sin(ang * 7)) * np.sin(ang * 23 + 1.3); iris = np.broadcast_to(lum((98, 114, 120)), c.shape) * (.62 + .62 * fib * sm(1.5, 4.5, rr))[..., None]
iris = over(iris, lum((138, 116, 78)), .55 * sm(4.4, 2.4, rr)); iris = over(iris, lum((22, 30, 36)), sm(IR - 1.7, IR - .1, rr)); iris *= (1 + .55 * sm(2, -5, bz) * sm(IR, 3, rr))[..., None]
ball = over(ball, iris, sm(IR + .25, IR - .25, rr)); ball = over(ball, lum((8, 8, 10)), sm(2.65, 2.25, rr))
ball *= (1 - .30 * sm(5, 15, np.abs(U)))[..., None] * (1 - .62 * np.exp(-np.clip(up - Z, 0, 99) / 1.9))[..., None]
for (ox, oz, r, a) in ((-2.3, 2.1, 1.15, .95), (2.0, -2.3, .8, .28)): ball = over(ball, lum((250, 252, 255)), a * sm(r + .3, r - .3, np.hypot(bx - ox, bz - oz)))
ball = over(ball, lum((170, 98, 88)), .8 * G(U + 14.2, Z - EZ + .9, 1.7, 1.7)); c = over(c, ball, eye)
c = over(c, lum((190, 128, 114)), .75 * np.exp(-((Z - lo + .35) / .40) ** 2) * inx * sm(-15.5, -12, U))      # вологий край нижньої повіки
c = over(c, lum((34, 22, 20)), .50 * np.exp(-((Z - lo + 1.1) / .5) ** 2) * inx * sm(-12, 0, U))
c = over(c, lum((18, 12, 12)), np.clip(sm(-.9, -.2, dU) * sm(1.5 + .9 * t, .5, dU) * inx * sm(-15.5, -11, U) * sm(15.5, 13.5, U), 0, 1))      # лінія вій
img = Image.fromarray(np.uint8(np.clip(c, 0, 1) * 255)); S = 1
# ── вії та брови — окремими волосинами ──
def hair(layer, p, q, bend, w, a):
    m = ((p[0] + q[0]) / 2 + bend[0], (p[1] + q[1]) / 2 + bend[1]); P = []
    for i in range(9): k = i / 8; P.append(tuple((1 - k) ** 2 * p[j] + 2 * k * (1 - k) * m[j] + k * k * q[j] for j in (0, 1)))
    for i in range(8): layer.line([((P[i][0] + 70) * K, (70 - P[i][1]) * K), ((P[i + 1][0] + 70) * K, (70 - P[i + 1][1]) * K)], fill=int(a * 255), width=max(1, int(w * K * (1 - .75 * i / 8))))
m = Image.new('L', (W, H), 0); dr = ImageDraw.Draw(m)
def curve(tt, hi): return EZ - 1.2 + 1.8 * tt + (5.0 * np.sin(np.pi * tt ** .82) if hi else -4.2 * np.sin(np.pi * tt ** 1.15))
for s in (-1, 1):
    for tt in np.linspace(.16, .99, 46): u = -15.5 + 31 * tt; z = curve(tt, True); l = 1.8 + 2.2 * tt + R.random(); hair(dr, (s * (EX + u), z), (s * (EX + u + l * (tt - .35) * 1.2), z + l * .55), (s * .3, -.5), .28, .9)
    for tt in np.linspace(.35, .97, 26): u = -15.5 + 31 * tt; z = curve(tt, False); hair(dr, (s * (EX + u), z - .6), (s * (EX + u + (tt - .4) * 1.6), z - 1.8 - .5 * R.random()), (0, 0), .16, .45)
    for _ in range(560):                                                                   # брова: від перенісся вгору-назовні, суворо зведена
        k = R.random() ** .85; w_ = (3.9 * (1 - k) ** .5 + 1.0) * sm(-.04, .10, np.array(k)); bx_ = 10.5 + 44 * k; bz_ = 41.2 + 8.6 * np.sin(min(k, 1) * 2.15) - 1.2 * k + (R.random() * 2 - 1) * w_
        an = np.radians(68 - 72 * k + R.normal() * 9 - 14 * np.sign(bz_ - 41.2 - 8.6 * np.sin(k * 2.15) + 1.2 * k)); l = 4.6 + 2.2 * R.random(); hair(dr, (s * bx_, bz_), (s * (bx_ + l * np.cos(an)), bz_ + l * np.sin(an) * .75), (0, .2), .34, .55 + .4 * R.random())
m = m.filter(ImageFilter.GaussianBlur(.06 * K)); ma = np.asarray(m, float) / 255; c = np.asarray(img, float) / 255
c = over(c, c * .55, np.clip(blur(ma.astype(np.float32), 1.4) * 1.1, 0, 1)); c = over(c, lum((26, 18, 15)), ma)
# ── проріз балаклави (альфа): м'який прямокутник, посередині трохи нижчий ──
def opening(X, Z): z0 = 11 + 3.2 * np.exp(-(X / 13) ** 2) + 7 * (np.abs(X) / 60) ** 4; z1 = 59.5 - 5 * (np.abs(X) / 60) ** 4; hz = (z1 - z0) / 2; q = (np.abs(X) / 59) ** 5 + (np.abs(Z - (z0 + z1) / 2) / hz) ** 5; return (1 - q ** .2) * hz
o = opening(X, Z); c *= (.35 + .65 * sm(0, 4.5, o))[..., None]
a = np.dstack([np.clip(c, 0, 1), sm(-.2, .2, o)]); Image.fromarray(np.uint8(a * 255 + .5)).resize((W // 2, H // 2), Image.LANCZOS).save(OUT)
Image.fromarray(np.uint8(np.clip(c, 0, 1) * 255)).resize((W // 2, H // 2), Image.LANCZOS).save(os.environ.get('FACE_PREVIEW', OUT + '.tmp.png')) if os.environ.get('FACE_PREVIEW') else None; print('ok')
