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

На великій карті (єдина на сайті) ці файли **більше не використовуються**: каміння, скеля, пеньок і цистерна — власні (`bigmap_nature.glb`, `blender/br_nature.py`),
текстури рельєфу й атлас листя — намальовані кодом (`tex/o_t_*.jpg`, `o_rock.jpg`, `o_leaves.webp`, `o_tuft.webp`, `tools/br_textures_nature.py`), дороги — `bigmap_roads.glb` (`blender/br_roads.py`). Старі лишились для порівняння (`?ext=old`).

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

### Батл Рояль — велика карта 1×1 км (`public/models/br/bigmap*.glb`, прототип)

Рельєф, дороги, поля, ліс, більшість будинків (`L_B*`), міст, причал, огорожі — власні, генерує `blender/br_bigmap.py`;
процедурні текстури цегли, асфальту, профнастилу й бетону — `tools/br_textures_extra.py`.
Будинки й авто `K_S_*` у грі — власні моделі (`bigmap_own.glb`, скрипт `blender/br_bigmap_own.py`), зроблені з нуля **за зразком** моделей зі списку нижче;
власні процедурні поверхні `tex/o_*.jpg` — `tools/br_textures_own.py` (замінили поверхні Poly Haven `p_*` у Батл Роялі).
Самі старі моделі лишились лише для порівняння (`?ext=old`).

Окремий набір `bigmap_ext.glb` (`K_S_*`) — моделі зі [Sketchfab](https://sketchfab.com), ліцензія
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Змінено: зменшено текстури, прибрано землю/траву зі сцен, змінено масштаб,
обʼєднано в одну модель;
відкриті ворота й двері (`S_barn`, `S_factory`, `S_hangar`) закрито площинами з фасаду тієї ж моделі — `tools/br_ext_plugs.py`.

- **Old Russian House** — автор vodum_games (`S_ruhouse1`). https://sketchfab.com/3d-models/5545835e67164fb49900a9aee589feee
- **Soviet Panel Brutal building (Baked)** — автор narighillya (`S_panel5`, один із двох будинків). https://sketchfab.com/3d-models/deb2133873534b8ebec4c97e5c7f6c3b
- **Old russian house** — автор akiprensky (`S_ruhouse2`). https://sketchfab.com/3d-models/857186ff54fd45ae85618c02ddd762c0
- **Old Village House** — автор SnowziN2 (`S_vilhouse`). https://sketchfab.com/3d-models/33d41e5097a64ebfb29f0d4ecfb98456
- **Old Wooden Barn (House 4)** — автор narighillya (`S_barn`). https://sketchfab.com/3d-models/3366ee69c2dd4908a99f386e07faa1d6
- **Abandoned Industrial Hangars - Game Ready** — автор Fevzi_Beydili (`S_hangar`, один ангар). https://sketchfab.com/3d-models/33955ebb463e4efc975b121338d36e56
- **Warehouse Building** — автор OmegaRedZA (`S_factory`). https://sketchfab.com/3d-models/0c37b0f92cb54e07a1e1c6c3df9f8439
- **Warehouses** — автор 99.Miles (`S_brickstore`). https://sketchfab.com/3d-models/e6e105d35b3f486292c42ffa52f363c0
- **Crashed Abandoned Car - Game Ready** — автор rashad-brahimli (`S_car1`). https://sketchfab.com/3d-models/66ef51a84c9843dda53bf0b4b9020011

### Батл Рояль — попередній боєць (вмикається лише `?sold=old`; звичайний — власний `soldier4.glb`/`fpgun4.glb`, зброя `guns.glb` теж власна) (`public/models/br/soldier3.glb`, `fpgun2.glb`, `blender/br_soldier3.py`, джерела в `blender/src/`)

Обидві моделі — [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), Sketchfab. Змінено: тіло посаджено на наш
скелет з анімаціями (нові ваги, зігнуті пальці), з текстури прибрано напис на спині, додано кольорові пов'язки гравця;
автомат зменшено, текстуру переведено у вершинні кольори. Зброя від першої особи (`fpgun2.glb`) — ті самі руки бійця й той самий автомат
з власною текстурою (1024 px), магазин відокремлено, ліву руку переставлено на цівку; коліматор — власний.

- **Soldier (Mixamo)** — автор tsaphnattsaphnatmbuyispidermb (тіло бійця). https://sketchfab.com/3d-models/379f325184c743f68a07774269eb5c56
- **HK 416 Assault Rifle - Low Poly** — автор derek_flanagan (автомат). https://sketchfab.com/3d-models/fbdf159836224d67b193ca527d4f4333

Звуки бою й атмосфери (`public/sfx/br-*.mp3`) — згенеровані в ElevenLabs.
Звуки «Чипи Гайс» (`public/sfx/eg-*.mp3`) і «Гран-при» (`public/sfx/gp-*.mp3`) — згенеровані в ElevenLabs.

### Крейзи — карти «Выше-ниже» (`public/img/stake/cards/*.jpg`)

Лиця карт — текстури з моделі [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), Sketchfab. Змінено: з моделі взято лише
текстури лиць (52 файли), геометрія карти й сорочка — власні.

- **52-Card Deck** — автор Yanez-Designs. https://sketchfab.com/3d-models/dc2e1196295e45649d4471791ed23f5b

Текстури матеріалів Крейзи (`public/img/stake/*.jpg`) — Poly Haven, CC0. Кубик (`public/models/stake/die.glb`) — власна модель.

## Гран-при

Траса, болід, трибуни, небо, текстури й вигадані команди та спонсори — власні, пораховані кодом (`blender/gp_*.py`, `tools/gp_*`, `public/gp/`). Сторонніх файлів немає.

Фізика машини гравця (`public/gp/drive.js`) — модель і числа з проєкту **fastest-lap**, автор Juan Manzanero, ліцензія MIT:
https://github.com/juanmanzanero/fastest-lap (шина, вага на колесах, аеродинаміка, привід; набір `limebeer-2014`). Перенесено на JavaScript вручну й
пристосовано до гри: свій крок, допомога гравцеві, покриття, удари. Файлів проєкту на сайті немає.

Характер керування болідом (шина, що тримає за межею; обертання йде за кермом; гасіння бокового зносу) — за проєктом **apex-formula-2026**,
Copyright 2026 Avi Hacker, J.D., ліцензія Apache-2.0 (текст — `licenses/Apache-2.0.txt`): https://github.com/ahacker-1/apex-formula-2026
(`js/vehicleDynamics.js`). Переписано й змінено під наш крок і наші числа.

```
MIT License

Copyright (c) 2021 Juan Manzanero

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
