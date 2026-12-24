# AGENTS.md — Blitz Stats (.exe)

- Живое дерево: `src-build/` (main.js, preload.js, renderer/, package.json).
- Версия: `src-build/package.json` (сейчас 2.3.4 в дереве, готовится к выпуску); корневой package.json несёт ту же версию. Канал для пользователей пока раздаёт 2.3.3 со 100%: открыт 22 Dec 2026 по приказу владельца без гейта репутации только для этого открытия, результат Microsoft по Setup и Portable 2.3.3 в ожидании (заявки поданы 22 Dec 2026 вечером: Setup 1d414b18-2a8b-45e1-ae12-61561cf0ba38, Portable bc769b43-faec-4a40-b929-867444c0a7de, дубль не подавать); для следующих версий гейт обязателен целиком, канал на красном не открываем. Сборка — только в CI на windows-latest; локальный NSIS на Linux не собирается.
- OTA-канал: GitHub Releases `Atomscar/blitz-stats-releases`, root `latest.yml` — только абсолютные URL в files[].url.
- Ключ Wargaming и HWID: сырые значения никогда не логировать и не показывать пользователю; только SHA-256 хеши.
- Доки потока 8: `src-build/docs-stream8/` (crash-репорты) + `docs/stream8/` в веб-репо (`blitz-stats-web/docs/stream8/`).
- Учёт реестра 338: пересечения между и внутри разделов и счёт работ — `src-build/docs/registry-338-overlaps-232.md`, детектор `src-build/tools/registry-overlaps232.test.cjs` (строк 338, работ не более 299, одна работа дважды не считается).
