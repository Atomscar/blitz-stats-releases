# Blitz Stats — офлайн-ассеты (2.2.5)

Локальные ассеты приложения: иконки танков и наград, флаги наций,
данные танков/эталонов и фоны тем. Всё скачано 10 Dec 2026 из открытых
источников, проверено (`file`, размер, код ответа источника; фоны —
сверка MD5 с API Poly Haven). Пустых файлов нет, дублей нет.
Полная опись с SHA-256 — `manifest.json` (932 файла, 18 723 813 байт
= 17,86 МиБ (= 18,7 МБ)).

## Состав

| Группа | Файлов | Размер | Что внутри |
|---|---:|---:|---|
| `tanks/big/` | 742 | 4 024 442 Б (3,84 МиБ) | Иконки всех 742 танков, `big.webp` с `api.blitzkit.app/tanks/<id>/icons/big.webp`. Все — настоящий WebP, 0 дублей по MD5. `small.webp` намеренно нет: это тёмные силуэты, приложение их больше не использует (2.1.9). |
| `achievements/wg/` | 96 | ~2,0 МБ | Медали Wargaming, `https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/<имя>.png`, все — настоящий PNG 180×180. Пробовано 254 кандидата, 200 отдали 96, остальные — 404. |
| `achievements/wikia/` | 65 | ~1,2 МБ | Фолбэк-иконки из вики Blitz (static.wikia.nocookie.net/wot-blitz5232) — те же 65 URL, что уже прописаны в `ACH_IMG_FALLBACK` в main.js. Файлы переименованы в `.webp`: вики отдаёт WebP несмотря на `.png` в URL. Включает `camper.webp` (Снайпер) и `markOfMastery*.webp` (Мастер, I/II/III степень) — на статике WG их нет (404). |
| `flags/` | 9 | 4 788 Б | Круглые флаги наций с `api.blitzkit.app/flags/circle/<нация>.webp`: ussr, germany, usa, france, uk, china, japan, european, other. |
| `data/` | 4 | 1 279 507 Б | `tanks.json` (742 танка: id, имя, уровень, нация, класс — из `FALLBACK_TANKS` в main.js), `tanks.pb` (BlitzKit definitions, 896 576 Б), `averages.pb` (BlitzKit expected values, 210 631 Б), `averages.json` (расшифрованные эталоны, 713 танков, копия из веб-репо). |
| `backgrounds/` | 16 | 10 492 072 Б (10,01 МиБ) | Фоны тем 1920×1920 JPG (downscale 11 Dec 2026, D-R2; оригиналы 4096×4096 — в архиве `~/workspace/blitz-stats-media-originals-4k-2026-12-11/`), Poly Haven (CC0): metal_plate, rusty_metal, green_metal_rust, corrugated_iron, rusty_corrugated_iron, metal_grate_rusty, brown_mud_02, burned_ground_01, dry_ground_rocks, rocky_terrain, asphalt_01, cracked_concrete, snow_02, sand_01, road_damaged, dark_rock. |

## Что НЕ вошло и почему

- **Картинки танков Wargaming (encyclopedia/vehicles, image)** — самый
  крупный полезный недостающий кусок (по оценке скрипта
  `tools/cache-wg-images.js`, у 547 из 742 танков есть `hd_thumbnail`).
  Нужен ключ Wargaming: `WG_APPLICATION_ID=<ключ> node
  tools/cache-wg-images.js src-build/assets/wg` — ключ только из env,
  его нет у сборщика ассетов и быть не должно. После этого шага
  установщик вырастет ещё примерно на 55–110 МБ.
- **`camper`, `markOfMastery`, `markOfMasteryI/II/III`,
  `jointVictory`, `avenger`** — 404 на статике WG (все варианты имён).
  Первые два закрыты вики-фолбэком; `jointVictory` («Совместная
  победа») и `avenger` («Мститель») нет нигде — для них остаётся
  честная ★ (как и раньше в коде).
- **Звуки уведомлений (файлы)** — не добавлены сознательно: приложение
  синтезирует звуки осциллятором WebAudio без файлов и без авторских
  прав (решение 2.2.3, `SOUND_THEMES` в renderer). Пакет Kenney UI
  Audio (CC0, 50 звуков) не удалось скачать: прямая ссылка на zip не
  отдаётся статическим HTML страницы (кнопка на JS), а пользы от
  ~1 МБ звуков для размера установщика нет. Если координатор решит,
  что файловые звуки нужны, — скачать zip вручную с
  https://kenney.nl/assets/ui-audio и положить в `sounds/`.
- **Фоны 8K** — не брали: файлы 1920px уже в ~1,6 раза шире окна приложения
  (1180×780); 8K — тот же файл в разы тяжелее без видимой пользы.
- **small-иконки танков, карты, 3D-модели** — не используются
  приложением сейчас; не тащить ради объёма.

## Лицензии и атрибуция

- **Wargaming** (медали, данные энциклопедии): фан-проект, данные —
  из официального Wargaming API/статики. Обязательный дисклеймер
  в футере приложения: «Blitz Stats — неофициальный фан-проект,
  не связан с Wargaming. World of Tanks Blitz и Wargaming ©
  Wargaming.net. Данные — из официального Wargaming API.»
- **BlitzKit** (иконки танков, флаги, tanks.pb, averages.pb): только
  данные/картинки, код не копировался. BlitzKit — открытый проект
  (AGPL), данные игры — из файлов игры. При переиспользовании
  соблюдать лицензию BlitzKit; хотлинк заменён локальными файлами.
- **Фэндом-вики Blitz** (`achievements/wikia/`): изображения с
  вики-сообщества, лицензия CC BY-SA (как у всего контента Фэндома).
  Атрибуция: «Иконки наград — Wiki World of Tanks Blitz
  (wot-blitz.fandom.com), CC BY-SA».
- **Poly Haven** (`backgrounds/`): все 16 текстур — **CC0 1.0**
  (public domain), атрибуция не требуется. Источник:
  https://polyhaven.com (проверено по API: размер и MD5 каждого
  файла совпали с заявленными).
- **BlitzKit averages.json**: данные BlitzKit (см. выше).

Существующий файл `src-build/assets/ATTRIBUTION.md` стоит дополнить
этими четырьмя строками (вики CC BY-SA, Poly Haven CC0, локальный
кэш BlitzKit/WG) — делает координатор при подключении.
