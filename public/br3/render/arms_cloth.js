/* render/arms_cloth.js — дрібна фактура рук: сукно рукава, в'язка тилу рукавиці, зерниста шкіра долоні. Карта рук 1024 дає 1,6–2,5 пікселя на міліметр — перед самим оком цього мало.
     const t = clothTex(aniso)      THREE.DataArrayTexture 256×256×3 з рівнями: плитка 16 мм; шар 0 — сукно (саржа з нитками рипстопу), 1 — сітчаста в'язка, 2 — шкіра
   Канали: RG — нахил (як у карті нормалей, ×2−1), B — яскравість (128 = без змін), A — висота. Рахується один раз під час завантаження (~25 мс), нічого не качається.
   Чому текстура, а не шум у шейдері: у неї є рівні й анізотропія, тож удалині нитки тихо зникають, а не розсипаються на квадрати. */
import { clothData } from '../build/micro.js';
const T3 = window.THREE, N = 256;
export function clothTex(aniso = 8, D = clothData()) {
  const t = new T3.DataArrayTexture(D, N, N, D.length / (N * N * 4)); t.format = T3.RGBAFormat; t.type = T3.UnsignedByteType; t.wrapS = t.wrapT = T3.RepeatWrapping; t.minFilter = T3.LinearMipmapLinearFilter; t.magFilter = T3.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t; }
