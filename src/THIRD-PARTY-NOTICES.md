# Blitz Stats — сторонние материалы (THIRD-PARTY-NOTICES)

Дата: 10 декабря 2026. Пакет Premium Look 1.0.0 (пункты 25–30).
Куда положить: корень репозитория `Atomscar/blitz-stats-web` и
`blitz-stats-exe-v2/src-build/` (в .exe — рядом с main.js).
Собственный код Blitz Stats — проприетарный, © 2026 Atomscar.
Ниже — только чужие материалы, которые реально используются.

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

## 2. НЕ используется (проверено, отклонено с причиной — см. README)

- **game-icons.net (CC BY 3.0, атрибуция обязательна)** — иконки классов
  танков НЕ взяты оттуда: свои SVG повторяют геометрию классов как в игре
  (ромб/квадрат/треугольник), а у game-icons нет танковых классов.
  Атрибуция не нужна — материал не используется.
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

## 3. ИСПОЛЬЗУЕТСЯ (добавлено 2.1.11.0 / 2.2.5, п.83, 59–60, 286)

- **Wargaming API и энциклопедия (World of Tanks Blitz)** — все живые
  данные статистики, энциклопедия танков и иконки танков (hd_thumbnail)
  — из официального Wargaming API. Blitz Stats — неофициальный
  фан-проект, не связан с Wargaming. World of Tanks Blitz и Wargaming ©
  Wargaming.net. Использование — по правилам Wargaming API для
  разработчиков (application_id пользователя, без обхода лимитов).
- **BlitzKit averages.pb** — эталонные средние значения по танкам
  (expected damage/winrate и др.) для WN8 и перцентилей: публичный файл
  `https://assets.blitzkit.app/averages.pb` (BlitzKit, © BlitzKit
  contributors). Иконки танков big.webp — `https://api.blitzkit.app/`.
  Данные BlitzKit используются как есть, с указанием источника в UI
  («BlitzKit averages»).
- **wotbreplay-parser (MIT)** — парсер реплеев `.wotbreplay` в .exe
  (п.59–60) — чистый порт по мотивам
  `eigenein/wotbreplay-parser` (MIT License, © eigenein). Только
  чтение: строгий pickle-whitelist (GLOBAL/REDUCE/BUILD запрещены).
  Полный текст MIT — как в разделе 1 (Feather).

## 4. ИСПОЛЬЗУЕТСЯ: встроенные шрифты (SIL OFL 1.1)

Шрифты виджета и интерфейса — локальные woff2 в `assets/fonts/`
(`renderer/fonts.css`), без внешних CDN. Все — SIL Open Font License 1.1:

- **Onest** — © The Onest Project Authors (текст лицензии: `assets/OFL.txt`).
- **Manrope** — © The Manrope Project Authors, SIL OFL 1.1.
- **Inter** — © The Inter Project Authors, SIL OFL 1.1.
- **JetBrains Mono** — © The JetBrains Mono Project Authors, SIL OFL 1.1.
- **Russo One** — © The Russo One Project Authors, SIL OFL 1.1.

Пакет 5 (2.2.7): выбор шрифта цифр виджета — только из этого списка.
