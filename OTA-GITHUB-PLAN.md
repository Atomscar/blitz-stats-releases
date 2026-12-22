# OTA через GitHub Releases — действующий порядок (с 2.1.5, актуализировано 12.12.2026)

Старый план эпохи временного хранилища и страницы канала Muse отменён
полностью: таких шагов в публикации больше нет.

## Как устроен канал
- Репозиторий канала: `Atomscar/blitz-stats-releases` (публичный).
- Приложение читает корневой `latest.yml`:
  `https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/latest.yml`
- `files[].url` в корневом `latest.yml` — ОБЯЗАТЕЛЬНО полный URL ассета
  релиза: `https://github.com/Atomscar/blitz-stats-releases/releases/download/v<версия>/BlitzStats-Setup-<версия>.exe`.
  Относительное имя резолвится против raw.githubusercontent.com и даёт 404
  (доказано логом пользователя на 2.1.15).
- OTA доказано сквозняком на реальном Windows: установленная 2.1.5 нашла
  2.1.6, обновилась по воздуху и перезапустилась как 2.1.6; дальше канал
  вёл 2.2.x, на 12.12.2026 канал на 2.2.9, 2.3.0 в разработке.

## Порядок публикации новой версии
1. Сборка в CI на windows-latest, зелёный smoke, проверка на реальном ПК
   пользователя. Канал до этого не переключать.
2. Сгенерировать blockmap + `latest.yml` из финального установщика:
   `node src-build/tools/make-latest-yml.js --installer BlitzStats-Setup-<версия>.exe --url https://github.com/Atomscar/blitz-stats-releases/releases/download/v<версия>/BlitzStats-Setup-<версия>.exe --out latest.yml`
   (переменных окружения инструмент не читает — только флаги).
3. Создать GitHub Release `v<версия>` с ассетами поименно (4): Setup
   `.exe`, `.exe.blockmap`, Portable `.exe`,
   `BlitzStats-Repair-<версия>.zip` (latest.yml в Release не кладётся:
   канал — корневой `latest.yml` в main, шаг 4).
4. Гейт репутации ДО переключения канала (fail-closed, ремонт
   21–22 Dec 2026): отправка Setup и Portable в Microsoft поименно
   с РАЗНЫМИ ID и чистый результат Microsoft по каждому файлу
   (pending — ожидание ответа, не провал владельца; детект — стоп
   до разбора), evidence несёт результат Microsoft рядом с ID с
   привязкой к SHA-256, вердикт VirusTotal, статистику и
   дату скана (свежесть ≤30 дней) по каждому из трёх файлов с
   привязкой к SHA-256, пропуск Defender — только код из allowlist
   av-gate232.cjs, не произвольный текст,
   `VT_API_KEY`, зелёный av-release-gate; evidence проверить одним
   входом по самим публикуемым файлам:
   `node src/tools/av-gate232.cjs publish av-gate-evidence.json <версия> BlitzStats-Setup-<версия>.exe BlitzStats-Portable-<версия>.exe BlitzStats-Repair-<версия>.zip`
   Красный выход = канал не переключать. Инструмент гейта исполняется из главной ветки с ремонтами, не из тега выпущенной версии; файлы релиза скачиваются из релиза тега с SHA-256 поименно, SBOM — из исходников тега отдельным checkout. Тот же гейт механически
   стоит в publish-channel (stable) и beta-channel workflow.
5. Обновить корневой `latest.yml` в репозитории канала на тот же файл
   (полный URL ассета из шага 2). Это и есть переключение канала.
6. Проверка после: установленная предыдущая версия находит обновление,
   скачивает и перезапускается новой; сайт синхронизируется той же версией.

Каталоги `updates/` и `gh-feed/` в дереве exe-v2 — архив, не канал.
