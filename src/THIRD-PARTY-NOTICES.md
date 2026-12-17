# Blitz Stats — сторонние материалы (THIRD-PARTY-NOTICES)

Обновлено: 13 декабря 2026 (HZ-0424: полная атрибуция npm-пакетов,
wikia в используемых, MIT eigenein, пути OFL всех шрифтов).
Собственный код Blitz Stats — проприетарный, © 2026 Atomscar.
Ниже — чужие материалы, которые реально используются, и отдельно —
проверенные, но не используемые.

## 1. Lucide Icons 1.89.0 — ИСПОЛЬЗУЕТСЯ (иконки интерфейса)

29 иконок вендорены как inline-SVG в `premium-look.js`
(источник: npm-пакет `lucide-static@1.89.0`, файлы `package/icons/*.svg`).
Лицензия — ISC, атрибуция не требуется, но указана здесь и на экране
«О программе» / в настройках («Остальное»). 7 из 29 иконок — производные
от проекта Feather (MIT, Cole Bemis): check, clipboard, command,
download, moon, search, x. Полный текст лицензии Lucide (ISC + список
Feather-иконок + MIT):

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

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

## 2. ИСПОЛЬЗУЕТСЯ: изображения достижений (wikia, CC BY-SA)

- **wikia (вики Blitz, Фэндом)**: 64 файла
  `assets/offline/achievements/wikia/*.webp` используются в renderer'е
  (число — по состоянию поставки 13.12.2026). ЧЕСТНО: CC BY-SA 3.0 у
  Фэндома лицензирует текст вики; изображения автоматически под неё не
  попадают и могут быть артом Wargaming под fair use — лицензия каждого
  файла отдельно не проверена. Атрибуция здесь и в ATTRIBUTION.md (футер приложения на них ссылается):
  «Иконки наград — Wiki World of Tanks Blitz (wot-blitz.fandom.com),
  CC BY-SA 3.0 для материалов вики». Если материал действительно
  CC BY-SA, производные от него — под той же лицензией (ShareAlike).
  До коммерческой продажи нужно решение владельца: проверить лицензию
  каждого файла, заменить своими/Wargaming API или принять условия.

## 3. НЕ используется (проверено, отклонено с причиной — см. README)

- **game-icons.net (CC BY 3.0)** — НЕ используется: каталога
  `assets/game-icons/` в поставке нет (проверено 13.12.2026), иконки
  классов танков — свои. Если набор вернут, нужна атрибуция CC BY 3.0
  здесь и в `assets/ATTRIBUTION.md`.
- **Kenney UI Pack (CC0, без атрибуции)** — НЕ используется: растровый
  PNG-набор (430 файлов) в игровом стиле, чуждый чистому интерфейсу
  статистики; SVG там нет.
- **uisfx (код MIT, аудио CC0)** — НЕ используется: текущий синтез Web Audio
  уже без файлов и работает; внедрён только семантический слой имён cue.
- **html-to-image (MIT)** и **html2canvas (MIT, заброшена с 2022)** —
  НЕ используются: PNG-карточка остаётся canvas-рендером P2 (надёжнее
  при кросс-доменных картинках танков и знаков классности).
- **Флаги наций, знаки классности, иконки танков** — свои/игровые
  (SVG флагов — собственные; знаки — картинки из игры; иконки танков —
  энциклопедия Wargaming / BlitzKit), сторонними наборами не заменялись.

## 4. ИСПОЛЬЗУЕТСЯ (добавлено 2.1.11.0 / 2.2.5, п.83, 59–60, 286)

- **Wargaming API и энциклопедия (World of Tanks Blitz)** — все живые
  данные статистики, энциклопедия танков и иконки танков (hd_thumbnail)
  — из официального Wargaming API. Blitz Stats — неофициальный
  фан-проект, не связан с Wargaming. World of Tanks Blitz и Wargaming ©
  Wargaming.net. Использование — по правилам Wargaming API для
  разработчиков (application_id пользователя, без обхода лимитов).
- **BlitzKit averages.pb** — эталонные средние значения по танкам
  (expected damage/winrate и др.) для WN8 и перцентилей: публичный файл
  `https://assets.blitzkit.app/averages.pb`. Иконки танков big.webp и
  флаги — `https://api.blitzkit.app/`, определения танков — из файлов
  игры через BlitzKit. ЧЕСТНО: код BlitzKit лицензирован AGPL-3.0, но
  код BlitzKit в Blitz Stats не копировался; AGPL на код сама по себе
  не даёт прав на игровые данные/картинки, права на них — у Wargaming и
  авторов. Атрибуция BlitzKit — здесь и в ATTRIBUTION.md, футер приложения на них ссылается. ScanCode
  честно краснеет на упоминании AGPL в `assets/offline/README.md`:
  whitelist без решения владельца не ставится. До коммерческой
  продажи нужно решение: разрешение, замена своими/Wargaming API
  данными или принятие copyleft-обязательств. ЧЕСТНО (HZ04/HZ07):
  из 742 танков 655 — expected BlitzKit, а 87 помечены estimated:true —
  это наша медианная оценка по уровню и классу (танки без expected и с
  малой выборкой mu.b<=0.5), а НЕ данные BlitzKit; в таблице
  blitzkit-averages.json они различимы полем estimated и списком
  estimatedTanks.
- **wotbreplay-parser (MIT)** — парсер реплеев `.wotbreplay` в .exe
  (п.59–60) — чистый порт по мотивам
  `eigenein/wotbreplay-parser` (MIT License, © eigenein). Только
  чтение: строгий pickle-whitelist (GLOBAL/REDUCE/BUILD запрещены).
  Полный текст лицензии:

  The MIT License (MIT)

  Copyright (c) eigenein

  Permission is hereby granted, free of charge, to any person obtaining
  a copy of this software and associated documentation files (the
  "Software"), to deal in the Software without restriction, including
  without limitation the rights to use, copy, modify, merge, publish,
  distribute, sublicense, and/or sell copies of the Software, and to
  permit persons to whom the Software is furnished to do so, subject to
  the following conditions:

  The above copyright notice and this permission notice shall be
  included in all copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
  EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
  MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
  NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
  BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
  ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.

## 5. ИСПОЛЬЗУЕТСЯ: встроенные шрифты (SIL OFL 1.1)

Шрифты виджета и интерфейса — локальные woff2 в `assets/fonts/`
(`renderer/fonts.css`), без внешних CDN. Все — SIL Open Font License 1.1:

- **Onest** — © The Onest Project Authors (текст лицензии:
  `assets/fonts/OFL-onest.txt`, копия — `assets/OFL.txt`).
- **Manrope** — © The Manrope Project Authors, SIL OFL 1.1
  (текст лицензии: `assets/fonts/OFL-manrope.txt`).
- **Inter** — © The Inter Project Authors, SIL OFL 1.1
  (текст лицензии: `assets/fonts/OFL-inter.txt`).
- **JetBrains Mono** — © The JetBrains Mono Project Authors, SIL OFL 1.1
  (текст лицензии: `assets/fonts/OFL-jetbrainsmono.txt`).
- **Russo One** — © The Russo One Project Authors, SIL OFL 1.1
  (текст лицензии: `assets/fonts/OFL-russoone.txt`).

Пакет 5 (2.2.7): выбор шрифта цифр виджета — только из этого списка.

## Runtime-зависимости приложения (npm, ПBI8-230)

В .exe рядом с кодом приложения едут все 33 npm-пакета из
build.files (прямые и транзитивные; версии и лицензии — из
package.json каждого пакета, сверено 13.12.2026, HZ01). Полные
тексты лицензий — в node_modules каждого пакета внутри asar;
исключения без файла LICENSE в upstream-пакете: discord-rpc
(лицензия MIT по полю license его package.json, текст MIT — ниже),
lazy-val, register-scheme (наш локальный no-op stub) и tr46 — для
них LICENSE с текстом MIT добавлен в поставку (HZ02), текст также
приведён ниже, чтобы атрибуция не зависела от node_modules:

- argparse 2.0.1 — Python-2.0
- bmp-js 0.1.0 — MIT
- builder-util-runtime 9.7.1 — MIT
- debug 4.4.3 — MIT
- discord-rpc 4.0.1 — MIT
- electron-updater 6.8.11 — MIT
- fs-extra 10.1.0 — MIT
- graceful-fs 4.2.12 — BlueOak-1.0.0
- idb-keyval 6.3.0 — Apache-2.0
- is-url 1.2.4 — MIT
- js-yaml 4.3.3 — MIT
- jsonfile 6.2.1 — MIT
- lazy-val 1.0.5 — MIT
- lodash.escaperegexp 4.1.2 — MIT
- lodash.isequal 4.5.0 — MIT
- ms 2.1.3 — MIT
- node-fetch 2.7.0 — MIT
- node-machine-id 1.1.12 — MIT
- regenerator-runtime 0.13.11 — MIT
- register-scheme 0.0.2 — MIT
- sax 1.6.1 — BlueOak-1.0.0
- semver 7.8.6 — ISC
- systeminformation 5.33.33 — MIT
- tesseract.js 7.0.0 — Apache-2.0
- tesseract.js-core 7.0.0 — Apache-2.0
- tiny-typed-emitter 2.1.0 — MIT
- tr46 0.0.3 — MIT
- universalify 2.0.1 — MIT
- wasm-feature-detect 1.10.1 — Apache-2.0
- webidl-conversions 3.0.1 — BSD-2-Clause
- whatwg-url 5.0.0 — MIT
- ws 7.5.15 — MIT
- zlibjs 0.3.1 — MIT

Не-MIT из списка: argparse — Python-2.0; graceful-fs и sax —
BlueOak-1.0.0; webidl-conversions — BSD-2-Clause; semver — ISC;
idb-keyval, tesseract.js, tesseract.js-core и wasm-feature-detect —
Apache-2.0 (включая traineddata tesseract.js). Тексты этих лицензий
лежат в node_modules соответствующих пакетов внутри asar.

MIT-текст для пакетов без файла LICENSE upstream:

The MIT License (MIT)

Copyright (c) snek (discord-rpc); Copyright (c) Vladimir Krivosheev
(lazy-val); Copyright (c) Sebastian Mayr (tr46); register-scheme —
локальный stub Blitz Stats, © 2026 Atomscar.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions: the above copyright notice and this
permission notice shall be included in all copies or substantial
portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT
WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED
TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE
OR OTHER DEALINGS IN THE SOFTWARE.

Electron и Chromium: LICENSE.electron.txt и LICENSES.chromium.html
едут в корне установленной папки приложения.
