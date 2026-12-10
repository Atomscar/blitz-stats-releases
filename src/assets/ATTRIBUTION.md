# Атрибуция графики Blitz Stats (для сайта И .exe)

Файл назначения: `blitz-stats-web/ATTRIBUTION.md` и `src-build/ATTRIBUTION.md`
(одинаковое содержание; в .exe — рядом с `LICENSE`). Страница «Credits»
в приложении/на сайте должна ссылаться на этот файл.

## Обязательно (CC BY — без этой страницы использовать нельзя)

| Что | Автор / источник | Лицензия | Где используется |
|---|---|---|---|
| Game Icons (`web/game-icons/*.svg`, 12 шт.: battle-tank, crosshair, medal, trophy-cup, cannon-shot, rank-1/2/3, laurels, star-medal, ribbon-medal, bullets) | Game Icons — Lorc, Delapouite, Skoll и др., https://game-icons.net | **CC BY 3.0** (https://creativecommons.org/licenses/by/3.0/) | Иконки рангов/медалей/прицела в «Технике» и наградах. Изменения: перекраска через `currentColor`/CSS, обрезка viewBox не менялась. |
| Hero Patterns (если будут скачаны паттерны, а не свой `hero-pattern.svg`) | Steve Schoger, https://heropatterns.com | **CC BY 4.0** | Фоновый паттерн под статистику, opacity 3–8%. Сейчас НЕ скачаны — используется свой паттерн без обязательств. |
| Transparent Textures (если будут скачаны тайлы) | авторы на https://www.transparenttextures.com | кредит автора тайла (условия сайта) | Только как слой под hero. Сейчас НЕ скачаны. |

## Лицензия в файле (хранить копию рядом с файлами)

| Что | Лицензия | Атрибуция в продукте |
|---|---|---|
| Lucide, спрайт `assets/icons.svg` (29 иконок) | **ISC** (+ часть иконок — Feather, MIT). Полный текст: `assets/Lucide-LICENSE.txt` — копия из `~/workspace/github-ops13/premium-look/vendor/lucide-LICENSE.txt` | Не нужна в UI; хранить текст лицензии рядом с файлами. |
| Tabler Icons (запасной набор, НЕ bundled — только если понадобится) | **MIT**, https://tabler.io/icons | Не нужна в UI; хранить LICENSE при добавлении. |
| Kenney Ranks Pack / Game Icons / UI Pack (НЕ bundled — см. `tools/fetch-kenney.sh`) | **CC0 1.0** (public domain) | Не нужна. |
| circle-flags | **MIT** | Не bundled — не используется (см. README п.5). |
| Onest, Manrope (variable, `assets/fonts/*.woff2`) | **SIL OFL 1.1** | Не нужна в UI; текст OFL — в `assets/fonts/OFL.txt` (добавить при установке шрифтов из Fontsource). |
| Sonner-паттерн тостов | **MIT** (паттерн, не код) | Только CSS-классы `.gfx-toast*` — кода Sonner нет. |
| canvas-confetti (анимации, другой агент) | MIT | См. `~/workspace/github-ops13/animations/web/canvas-confetti-LICENSE`. |

## Собственное / Wargaming

- Логотип `logo-3d.webp` — сгенерирован для проекта, свой.
- Фоны тем `bg-battle.webp`, `bg-metal.webp`, `bg-sunset.webp`
  (2.2.6: оставлены только webp — jpg-дубли и `bg-battle-1600.webp`
  удалены, в коде ссылок на них нет) и `og-image.jpg/.webp` —
  **сгенерированы для проекта 10.12.2026 (Muse), свои**: обобщённые
  танки без логотипов, флагов, знаков различия и читаемых маркировок;
  чужих фото/артов нет. Старые файлы фонов с неподтверждённым
  происхождением заменены 10.12.2026 — в деревьях их больше нет.
- Фоны тем `assets/offline/backgrounds/*_4k.jpg` (16 текстур, 2.2.6) —
  **Poly Haven, CC0 1.0** (public domain), https://polyhaven.com:
  атрибуция не обязательна, одна строка — в футере приложения.
- Иконки танков `assets/offline/tanks/big/*.webp` и круглые флаги
  `assets/offline/flags/*.webp` — **BlitzKit** (данные игры из файлов
  игры, api.blitzkit.app): локальные копии, хотлинка нет.
  Флаги наций в интерфейсе рисуются inline-SVG (свои); круглые
  флаги BlitzKit лежат в комплекте как резерв.
- Медали `assets/offline/achievements/wg/*.png` — **Wargaming**,
  статика энциклопедии; `assets/offline/achievements/wikia/*.webp` —
  **вики Blitz (Фэндом), CC BY-SA**.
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
