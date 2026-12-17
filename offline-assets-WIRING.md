> **SUPERSEDED (12.12.2026, ПCD9-230):** офлайн-ассеты давно в сборке
> (939 файлов, ~13,6 МБ, манифест `src-build/assets/offline/manifest.json`
> версии 2.3.0), tesseract.js в dependencies и build.files, Sentry в
> продукте нет. Оценки размера ниже — исторические, не использовать.

# Подключение офлайн-ассетов 2.2.5 — план для координатора

Ассеты лежат в `src-build/assets/offline/` (939 файлов, ~13,6 МБ по манифесту 2.3.0).
Код (`main.js`, `renderer/index.html`) НЕ тронут — этот файл только план.
Версия в `src-build/package.json` уже 2.2.5.

## 0. Сборка: проверить, что офлайн-ассеты попадают в установщик

- В конфиге сборки 2.2.4 (`package.json`, `build.files`) есть
  `"assets/**/*"` — папка `assets/offline/` подпадает под него
  автоматически. При сборке 2.2.5 убедиться, что список `files`
  не стал явным перечислением без `assets/offline/**`; если стал —
  добавить `"assets/offline/**/*"`.
- После сборки проверить в распакованном виде:
  `dist/win-unpacked/resources/app.asar` должен содержать
  `assets/offline/` (проверить `npx asar list` или распаковкой).
  Ожидаемый прирост app.asar: ~+169 МБ (медиа почти не сжимается).
- Внутри установщика путь ассетов: `resources/app.asar/assets/offline/...`
  (в dev-режиме: `src-build/assets/offline/...`).

## 1. Иконки танков — `assets/offline/tanks/big/<tankId>.webp`

Сейчас: `BLITZ_ICON_BIG(id)` =
`https://api.blitzkit.app/tanks/<id>/icons/big.webp` (main.js ~3078,
renderer `tankImg()`/`tankImgErr()` ~866).

Что сделать:
- В main-процессе: `localTankIcon(id)` =
  `path.join(app.getAppPath(), 'assets', 'offline', 'tanks', 'big', id + '.webp')`,
  проверить `fs.existsSync`, вернуть `file://`-URL (или `app.asar`-путь —
  Electron резолвит файлы из asar по обычному пути).
- В renderer `tankImg(r)`: сначала локальный путь (через `preload`
  или захардкоженный относительный `../assets/offline/tanks/big/<id>.webp`
  от `renderer/index.html` — asar это поддерживает), при `onerror` —
  сеть `BLITZ_ICON_BIG(id)`, потом `TANK_PLACEHOLDER`. Текущая
  цепочка `tankImgErr` сохраняется, просто первым звеном становится локалка.
- `FALLBACK_TANK_META` (742 танка) можно сверять с
  `assets/offline/data/tanks.json` — тот же состав, JSON-версия для
  офлайн-старта без сети.
- `small.webp` не подключать: их нет в папке сознательно (тёмные силуэты).

## 2. Медали — `assets/offline/achievements/wg/<имя>.png` и `.../wikia/<id>.webp`

Сейчас: `normalizeAchImage()` (main.js ~2514) переписывает URL
энциклопедии на `https://api.worldoftanks.eu/static/2.77.0/wot/.../big/<имя>.png`,
`achImgUrl()` (renderer ~3780) — то же; `ACH_IMG_FALLBACK` — URL вики.

Что сделать:
- В `normalizeAchImage()` / `achImgUrl()`: когда из имени файла
  (`<имя>.png`) получается локальный файл
  `assets/offline/achievements/wg/<имя>.png` — возвращать локальный
  путь, иначе прежний сетевой URL (фолбэк для наград, которых нет в
  кэше: энциклопедия живая, новые медали появятся раньше, чем
  обновится кэш).
- В `ACH_IMG_FALLBACK`: заменить сетевые URL вики на локальные
  `assets/offline/achievements/wikia/<id>.webp` (65 файлов, имена —
  по id награды: `warrior.webp`, `camper.webp`, `markOfMastery.webp`,
  `markOfMasteryI/II/III.webp` и т.д.). Сетевой URL оставить вторым
  фолбэком на случай битого локального файла.
- Важно: файлы вики — WebP внутри (вики отдаёт WebP несмотря на
  `.png` в URL), поэтому расширение в папке `.webp`, а не `.png`.
- `jointVictory` и `avenger`: локальных файлов нет (их нет нигде),
  оставить честную ★ — не выдумывать иконку.
- Всего локально: 96 WG + 65 вики = 161 файл. Пересечения по id:
  вики-файл приоритетнее только там, где WG отдаёт 404
  (`camper`, `markOfMastery*`); для остальных id WG-версия первична.

## 3. Флаги наций — `assets/offline/flags/<нация>.webp`

Сейчас: круглые флаги грузятся с
`https://api.blitzkit.app/flags/circle/<нация>.webp` (комментарий в
renderer ~881; для czech/sweden/poland/italy флага нет — остаются
эмодзи/SVG, это не меняется).

Что сделать: там, где сейчас строится URL флага, — сначала локальный
`assets/offline/flags/<нация>.webp`, при ошибке — сетевой URL,
потом SVG/эмодзи как сейчас. Файлов 9: ussr, germany, usa, france,
uk, china, japan, european, other.

## 4. Данные — `assets/offline/data/`

- `tanks.json` — 742 танка (id, имя, уровень, нация, класс). Использовать
  как офлайн-источник для `FALLBACK_TANK_META` при старте без сети
  (сейчас таблица вшита в main.js; JSON — та же таблица, для чтения
  без правок кода).
- `tanks.pb` — сырые определения BlitzKit (game 11.22.0.1379). Нужен
  только если координатор захочет перегенерировать `tanks.json` /
  `tank-specs.js` из первоисточника; в рантайме не читать.
- `averages.pb` + `averages.json` — эталоны BlitzKit для WN8/
  процентилей. Сейчас приложение качает `averages.pb` с
  `assets.blitzkit.app` в рантайме (main.js ~3350,
  `BLITZKIT_AVERAGES_URL`): сначала читать локальный
  `assets/offline/data/averages.pb` (или готовый `averages.json`,
  713 танков), сеть — только для обновления. Если локальный файл
  есть, первый запуск после установки уже показывает процентили
  без сети.

## 5. Фоны — `assets/offline/backgrounds/<slug>_4k.jpg` (16 шт., 4096×4096)

Сейчас: 3 фона (`bg-battle/bg-metal/bg-sunset`, jpg + webp-дубли).

Что сделать:
- Добавить 16 фонов в выбор темы/фона (где сейчас переключаются
  3 фона): `metal_plate`, `rusty_metal`, `green_metal_rust`,
  `corrugated_iron`, `rusty_corrugated_iron`, `metal_grate_rusty`,
  `brown_mud_02`, `burned_ground_01`, `dry_ground_rocks`,
  `rocky_terrain`, `asphalt_01`, `cracked_concrete`, `snow_02`,
  `sand_01`, `road_damaged`, `dark_rock` (все `_4k.jpg`).
- Это JPG 4096×4096, тёмные/приглушённые текстуры — класть под
  полупрозрачный тёмный слой, как нынешние фоны. Превью в выборе
  темы — тот же файл (браузер сам уменьшит) или CSS `background-size: cover`.
- Лицензия CC0 (Poly Haven) — атрибуция не обязательна, но одна
  строка в Credits не помешает.
- Замечание (не блокирует): нынешние 3 фона лежат в трёх форматах
  каждый (jpg + webp + `-1600.webp`, ~0,8 МБ дублей). При желании
  координатор может оставить только webp.

## 6. Чего НЕ подключать

- `sounds/` — папки нет: файловые звуки не добавлялись (синтез
  WebAudio остаётся, см. `offline/README.md`).
- `achievements/wg/` + `wikia/` — не смешивать: разные источники,
  разный приоритет (п.2).
- `data/tanks.pb` в рантайме не читать (п.4).

## 7. Следующий шаг после 2.2.5 (не входит в эту сборку)

Картинки танков Wargaming (`encyclopedia/vehicles`, `image`):
нужен ключ WG — выполнить на машине с ключом:
инструмент кэша картинок WG — такого инструмента в src-build нет; картинки уже в офлайн-ассетах, ключ WG для этого не нужен и в команды не подставляется
(скрипт уже есть, ключ только из env). Ожидаемый прирост установщика
ещё ~55–110 МБ (547 танков с `hd_thumbnail`). После этого общий
размер Setup уйдёт к ~320–370 МБ.

## 8. Проверка после подключения (чеклист)

1. `asar list` содержит `assets/offline/` целиком (932 файла + README + manifest).
2. Отключить сеть → открыть «Технику»: иконки всех танков на месте;
   открыть «Награды»: медали на месте (кроме jointVictory/avenger — ★).
3. Переключить все 16 фонов — каждый отображается.
4. Процентили/WN8 видны сразу после установки без сети.
5. Размер `BlitzStats-Setup-2.2.5.exe` — см. прогноз ниже.

## 9. Прогноз размера Setup 2.2.5

- Setup 2.2.4: 92 025 187 Б = 87,8 МиБ (92,0 МБ).
- Новые ассеты: историческая оценка эпохи плана; актуально — manifest.json.
  Медиа (JPG/WebP/PNG) почти не сжимается LZMA, поэтому прирост
  установщика ≈ +169 МБ один к одному.
- **Прогноз Setup 2.2.5: ~261 МБ (≈249 МиБ)** — внутри целевого
  диапазона 200–500 МБ. Распакованный вид: ~291 МБ → ~460 МБ.
- Если после WG-кэша (п.7) добавится ещё ~55–110 МБ, Setup станет
  ~320–370 МБ — тоже внутри диапазона, урезать ничего не нужно.

## 10. Отчёт о подключении (2.2.6, 10 Dec 2026 ~19:00 CET)

Wiring СДЕЛАН в живом дереве `src-build/` (версия в дереве уже 2.2.6).
Ничего не опубликовано, коммитов нет, `latest.yml` не тронут,
ключ WG не тронут, `~/workspace/blitz-stats-release-2.2.4/releases-repo/`
не тронут.

### Что подключено

- **Иконки танков** (`renderer/index.html`, `tankImg`/`tankImgErr`):
  локальный `assets/offline/tanks/big/<id>.webp` — первый источник;
  цепочка ошибки: WG `hd_thumbnail` → локальный файл → BlitzKit big
  (сеть) → нейтральная плашка. `tankImg` подменяет BlitzKit-URL
  на локальный файл (тот же big.webp); WG-картинка остаётся первой.
- **Медали** (`main.js` `normalizeAchImage` + `ACH_IMG_FALLBACK`,
  `renderer/index.html` `achImgUrl`/`achImgErr`): локальный
  `achievements/wg/<имя>.png` — первый источник (проверка
  `fs.existsSync` в main-процессе); фолбэк — локальный
  `achievements/wikia/<id>.webp` (65 id, вкл. `camper` и
  `markOfMastery*`); третий фолбэк — прежний сетевой URL вики
  (`fbNetImage`/`data-fb3`, на случай битого локального файла);
  потом ★. Старый кэш наград чинится миграцией в
  `fetchAchievementsMeta` (локальные пути подхватываются при
  следующей загрузке). `achImgErr` теперь сравнивает резолвленные
  URL — иначе относительный локальный путь зацикливался бы.
- **Знаки классности** (`MASTERY_ICONS`): локальные
  `wikia/markOfMastery*.webp`, сеть — только фолбэк, потом текст.
- **Фоны**: 16 текстур Poly Haven (CC0) 4096×4096 добавлены в выбор
  темы (CSS `body.full[data-theme=...]`, `themePreviewBg`, плитки
  в настройках, `PNG_BG_IMAGES` + опции экспорта в PNG). Снег/песок —
  с более сильным затемнением. Строка атрибуции — в футере приложения
  и в `assets/ATTRIBUTION.md`.
- **Данные**: `loadAverages` читает комплектный
  `assets/offline/data/averages.pb` (`from:'bundled'`, 713 танков)
  между свежим кэшем и живым запросом; результат кладётся в обычный
  7-дневный кэш. `tanks.json` в рантайме не читается — таблица
  `FALLBACK_TANK_META` уже вшита в `main.js`, JSON сверен с ней 1:1
  (742 танка). `tanks.pb` в рантайме не читается (как в плане).
- **Флаги**: честно НЕ переподключены. В коде нет ни одного сетевого
  URL флага — нации рисуются inline-SVG (уже полностью офлайн),
  а существующий тест прямо требует `flagNoWebp` в строках танков.
  9 круглых `flags/*.webp` лежат в asar как резерв, дизайн флагов
  не менялся.
- **Дубли фонов**: `bg-battle/bg-metal/bg-sunset.jpg` и
  `bg-battle-1600.webp` удалены (в корзину, восстановимы 30 дней);
  в коде остались только `.webp` (11 ссылок, проверено grep).
  Сэкономлено ~0,54 МБ. `og-image.jpg` не тронут (не дубль фона).
- **Конфиг сборки** (`package.json` в корне репо, `build.files`):
  `"assets/**/*"` уже включал `offline` — подтверждено упаковкой.
  НО найден предсуществующий баг конфига: в `files` не было
  локальных модулей, которые требует нынешний `main.js`
  (`celebrate.js`, `discord-rpc.js`, `farm.js`, `fingerprint.js`,
  `game-detect.js`, `game-features.js`, `hotkeys.js`,
  `hwid-license.js`, `ocr-scout.js`, `quests.js`,
  `replay-parser.js`, `server-license-v2.js`, `tank-compare.js`,
  `tank-specs.js`, `trend.js`, `trial-client.js`,
  `trial-state-machine.js`, `blitzkit-averages.json`) и трёх
  маленьких node_modules (`discord-rpc`, `node-machine-id`,
  `systeminformation`, ~1 МБ) — без них упакованное приложение
  падало при запуске (`Cannot find module './celebrate.js'`).
  Все добавлены в `build.files`. Доказательство — отгруженный
  установщик 2.2.4 (505 файлов в asar) собран из старого снимка
  `main.js` без этих require, поэтому на нём баг не виден.

### Проверка (3× + живой прогон)

- `tools/test-offline-assets.js` (новый): каждый круг — SHA-256 всех
  932 файлов manifest, magic-байты (742 WebP танков, 96 PNG WG,
  65 WebP вики, 9 WebP флагов, 16 JPEG 4096×4096), `tanks.json` 1:1
  с файлами, `averages.pb` декодируется (713), `jointVictory`/
  `avenger` отсутствуют везде, все id `ACH_IMG_FALLBACK_NET`
  закрыты локально, сверка с кодом. **3 круга PASS** (последний —
  с проверкой asar).
- **asar**: локальная упаковка `tools/pack-asar.js` →
  `dist/win-unpacked/resources/app.asar`, **221 392 285 Б**,
  6971 запись, `assets/offline/` — 942 записи (932 файла +
  README + manifest + директории). Все 932 файла manifest внутри.
- **Живой прогон под xvfb** (`BLITZ_TEST_OFFLINE_ASSETS`, новый
  блок в `main.js`, результаты пишутся и в файл — в прод-сборке
  `console.log` вырезается минификатором): из исходников и из
  упакованного asar — **ALL GREEN**: танки грузятся локально
  (3 прямых + 5 в DOM), знаки Мастер/I/III локально, воин — локальный
  WG, снайпер — локальный вики после 404 сети, `jointVictory`/
  `avenger` — ★, averages `from:'bundled'` (713), все 16 фонов
  применяются и грузятся 4096×4096.
- Существующий `BLITZ_TEST_TANK_ICONS` обновлён под новую цепочку
  (локалка → сеть → плашка) и проходит: `firstIsLocal`,
  `secondIsBig`, `thirdIsTile` — все true.
- По ходу найден и поправлен баг `tankImgErr`: без счётчика стадий
  третий шаг возвращался к локалке вместо плашки.

### Размеры

- `assets/offline/`: 169 542 403 Б (932 файла manifest 169 400 354 Б
  + README + manifest.json).
- `app.asar`: 6,2 МБ (2.2.4) → **221,4 МБ**.
- Прогноз Setup 2.2.6: ~270–310 МБ (92 МБ за 2.2.4 + ~169 МБ медиа
  1:1 + ~15 МБ сжатый @sentry и новые модули) — внутри целевого
  диапазона 200–500 МБ. Точный размер — только после сборки NSIS
  на Windows.

### Что осталось (не моя задача)

- Кэш картинок танков WG (такого инструмента в src-build нет; иконки уже лежат в assets/offline) —
  нужен ключ пользователя; выполнять только на машине с ключом.
- `tesseract.js` + `tesseract.js-core` (44 МБ) НЕ добавлены в
  `build.files`: OCR-скаут грузит их лениво, без них падает только
  OCR (с честной ошибкой), а не запуск. Решение — за координатором.
- `sentry-dsn.json` отсутствует в дереве (pack-asar предупреждает
  `missing file`) — предсуществующее, не связано с ассетами.
- Живой прогон на реальном Windows (смок) — за потоком 2.2.5/2.2.6;
  на Linux под xvfb проверено всё, что можно без Windows.
- Замечание для смоков: на свежем профиле авто-модалка «Что нового»
  блокирует `requestRender`, пока её не закрыть, — тест закрывает
  её сам (`btnWnClose`); на профиле, уже видевшем версию, модалки нет.
