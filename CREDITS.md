# Сторонні матеріали

## 3D-моделі

- **Western Electric 500 Vintage Rotary Telephone** — автор [Skyice](https://sketchfab.com/vicky12218),
  [Sketchfab](https://sketchfab.com/3d-models/western-electric-500-vintage-rotary-telephone-4425a0d9629c420788cf6b0d072f4564),
  ліцензія [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/).
  Використано в режимі «Нищий кейс» (телефон банкіра): `public/models/dnd/phone.glb`.
  Змінено: спрощено сітку, стиснуто текстури, трубку відокремлено (`blender/dnd_phone_import.py`).

### Батл Рояль — острів лобі (`public/models/br/island_kit.glb`, `blender/br_island2.blend`)

Усі — [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), Sketchfab. Змінено: розібрано на окремі моделі,
стиснуто текстури, розставлено на власному острові.

- **(FREE) Low Poly Game Assets** — автор lowPolyBoy: дерева, ялинки, будинки, мотузковий міст, вежа.
  https://sketchfab.com/3d-models/bbbfbeccfc9047b8b3f15b1c90061cdf
- **Free Pack - Rocks Stylized** — автор polyone: каміння й скелі.
  https://sketchfab.com/3d-models/7c60b4d1b8ab4187965f30c5e0212fc0
- **Stylized Palm Tree** — автор KrazzyElf: пальми.
  https://sketchfab.com/3d-models/22c3a3d3fb7146cfa22850fa31390e5d
- **Military Tent** — автор Khatagames: намети табору.
  https://sketchfab.com/3d-models/d0d6d9a9f5ab4939932dd27bbaa5ca7d

### Батл Рояль — арена фіналу (`public/models/br/arena_kit.glb`, `blender/br_arena2.blend`)

Додатково до острова, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), Sketchfab:

- **Stylized Ancient Archway** — автор vld.y: моховa арка над входами храму.
  https://sketchfab.com/3d-models/c0ce836f20054484850866c7385b750c
- **Ancient Ruins** — автор c3posw01: напівкругла зруйнована стіна й каміння руїн.
  https://sketchfab.com/3d-models/105c85f4668245208fe71cac4861cf8c

### Батл Рояль — острів 3 (`public/models/br/island3.glb`, `island_kit3.glb`, `fpgun.glb`)

Рельєф, дерева, маяк, вітряк, причал, човни, табір, камʼяне коло, гвинтівка від першої особи та інші моделі `L_*` — власні,
згенеровані скриптами `blender/br_island3.py`, `blender/br_island3_place.py`, `blender/br_fpgun.py`. Будинки села (фахверк, камʼяні,
сарай, ратуша) — теж власні. Техніка бази, намети й міст — із набору `island_kit.glb` (автори вище).

### Батл Рояль — текстури й скани Poly Haven (`public/models/br/tex/*`, `public/models/br/island_kitph.glb`)

Усе з [Poly Haven](https://polyhaven.com), ліцензія [CC0](https://creativecommons.org/publicdomain/zero/1.0/) (вказувати авторів не обовʼязково —
записано для порядку). Текстури зведені до «множника деталей» поверх власної палітри (`tools/br_textures.py`), моделі спрощені й
перефарбовані в сірий камінь (`blender/br_phkit.py`).

- Текстури рельєфу: `leafy_grass`, `forrest_ground_01`, `rock_face_03`, `coast_sand_01`, `brown_mud_dry`, `snow_02`.
- Текстури поверхонь: `brown_planks_03`, `bark_brown_02`, `rustic_stone_wall`, `white_plaster_rough_01`, `rusty_metal_02`,
  `clay_roof_tiles`, `denim_fabric`, `thatch_roof_angled`, `cliff_side`.
- Атлас листя (`leaves.webp`): гілки з `island_tree_02`, вайї з `fern_02`; хвоя й пальмове листя — намальовані скриптом.
- Моделі (каміння, пень, граната): `boulder_01`, `namaqualand_boulder_04`, `rock_07`, `rock_09`, `stone_01`, `rock_face_02`,
  `tree_stump_01`, `stick_grenade`.
  (`stick_grenade` лишилась у наборі, але в грі більше не показується: граната тепер власна модель — `BR3.nadeModel()` у `public/br/brcore.js`.)

Звуки бою й атмосфери (`public/sfx/br-*.mp3`) — згенеровані в ElevenLabs.
