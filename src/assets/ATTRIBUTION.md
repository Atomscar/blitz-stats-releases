# Атрибуция графики Blitz Stats (для сайта И .exe)

Файл лежит в `assets/ATTRIBUTION.md` обоих деревьев (desktop и web,
одинаковое содержание байт-в-байт). Страница «Credits»
в приложении/на сайте должна ссылаться на этот файл.

## Обязательно (CC BY — без этой страницы использовать нельзя)

Game Icons и Hero Patterns в комплект НЕ входят (удалены в 2.3.0 как мёртвые: 0 ссылок в коде) — обязательств по ним нет.

| Что | Автор / источник | Лицензия | Где используется |
|---|---|---|---|
| Hero Patterns (если будут скачаны паттерны) | Steve Schoger, https://heropatterns.com | **CC BY 4.0** | Фоновый паттерн под статистику, opacity 3–8%. Сейчас НЕ скачаны и не используются — обязательств нет (см. выше). |
| Transparent Textures (если будут скачаны тайлы) | авторы на https://www.transparenttextures.com | кредит автора тайла (условия сайта) | Только как слой под hero. Сейчас НЕ скачаны. |

## Лицензия в файле (хранить копию рядом с файлами)

| Что | Лицензия | Атрибуция в продукте |
|---|---|---|
| Lucide, спрайт `assets/icons.svg` (29 иконок) | **ISC** (+ часть иконок — Feather, MIT). Полный текст: `assets/Lucide-LICENSE.txt` — копия в обоих деревьях | Не нужна в UI; хранить текст лицензии рядом с файлами. |
| Tabler Icons (запасной набор, НЕ bundled — только если понадобится) | **MIT**, https://tabler.io/icons | Не нужна в UI; хранить LICENSE при добавлении. |
| Kenney Ranks Pack / Game Icons / UI Pack (НЕ bundled — см. `tools/fetch-kenney.sh`) | **CC0 1.0** (public domain) | Не нужна. |
| circle-flags | **MIT** | Не bundled — не используется (см. README п.5). |
| Onest, Manrope (variable, `assets/fonts/*.woff2`) | **SIL OFL 1.1** | Не нужна в UI; тексты OFL — в `assets/fonts/OFL.txt` и `assets/fonts/OFL-*.txt` по шрифтам (Inter, JetBrains Mono, Manrope, Onest, Russo One). |
| Sonner-паттерн тостов | **MIT** (паттерн, не код) | Только CSS-классы `.gfx-toast*` — кода Sonner нет. |
| canvas-confetti v1.9.3 (анимации; web `assets/confetti.min.js`, exe `renderer/confetti.js`) | **ISC** (© Kiril Vatev) | Полный текст: `assets/canvas-confetti-LICENSE` — копия в обоих деревьях, публикуется рядом с библиотекой. |

## Собственное / Wargaming

- Логотип `logo-3d.webp` — сгенерирован для проекта, свой.
- Иконки медалей `offline/achievements/own/*.png` (jointVictory,
  avenger, medalSkirmish) — **собственные Blitz Stats**, рисованы
  программно 13.12.2026, не арт Wargaming.
- Фоны тем `bg-battle.webp`, `bg-metal.webp`, `bg-sunset.webp`
  (2.2.6: оставлены только webp, jpg-дубли удалены; широкий вариант
  фона боя шириной 1600 есть только на web — hero-фон оболочки,
  используется в `index.html` и precache `sw.js`, в exe его нет)
  и `og-image.jpg` (только web: og:image/twitter:image сайта; в exe
  его нет, `og-image.webp` ни в одном дереве нет) —
  **сгенерированы для проекта 10.12.2026 (Muse), свои**: обобщённые
  танки без логотипов, флагов, знаков различия и читаемых маркировок;
  чужих фото/артов нет. Старые файлы фонов с неподтверждённым
  происхождением заменены 10.12.2026 — в деревьях их больше нет.
- Фоны тем `assets/offline/backgrounds/*_4k.jpg` (только exe, 2.2.7) —
  **сгенерированы для проекта 11 Dec 2026 (свои)**. 16 старых текстур
  Poly Haven удалены из комплекта в 2.2.7.
- Иконки танков `assets/offline/tanks/big/*.webp` и круглые флаги
  `assets/offline/flags/*.webp` (только exe) — **BlitzKit** (данные игры из файлов
  игры, api.blitzkit.app): локальные копии, хотлинка нет.
  Флаги наций в интерфейсе рисуются inline-SVG (свои); круглые
  флаги BlitzKit лежат в комплекте как резерв.
- Медали `assets/offline/achievements/wg/*.png` — **Wargaming**,
  статика энциклопедии; `assets/offline/achievements/wikia/*.webp` —
  **вики Blitz (Фэндом)**: CC BY-SA 3.0 лицензирует текст вики,
  изображения могут быть артом Wargaming (fair use), лицензия каждого
  файла не проверена — атрибуция здесь, решение владельца до продажи.
- Иконки танков и медали — **только из Wargaming API** (см. `tools/cache-wg-images.js`):
  энциклопедия `encyclopedia/vehicles` (image/contour_image) и `encyclopedia/achievements`
  (image_big). Кэшируются локально, хотлинка нет.
- **Дисклеймер (обязателен в футере сайта и .exe, см. патчи):**
  «Blitz Stats — неофициальный фан-проект, не связан с Wargaming. World of Tanks Blitz
  и Wargaming © Wargaming.net. Данные — из официального Wargaming API.»

## НЕ использовать (п.16)

- Textures.com — лимит выручки $150k; Share Textures — запрет редистрибуции;
  Wallhaven — неясные права на изображения.
- Распаковка файлов игры, копирование ассетов BlitzKit/BlitzStars, хотлинк чужого CDN.
