# Шарики 3 — запікання нових карт: той самий mb3_bake.py, лише кольори й світло з mb3_looks3.py
#   E:\Blender\blender.exe -b --factory-startup --python blender/mb3_bake3.py -- <карта> <тека> [проб]
import sys, os
D = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, D)
import mb3_looks, mb3_looks3
mb3_looks.LOOK.update(mb3_looks3.LOOK); __file__ = os.path.join(D, 'mb3_bake.py'); exec(compile(open(__file__, encoding='utf8').read(), __file__, 'exec'))
