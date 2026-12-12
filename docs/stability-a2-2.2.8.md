# Blitz Stats 2.2.8 — раздел А2 «Стабильность» (п.18–41): решения и блокеры

Дата: 12 Dec 2026. Код пакета П2 сделан локально в обоих деревьях
(staging + живое, байт-идентично), сайт — локально без деплоя.
Здесь — то, что кодом не закрывается: аккаунты, деплои, честные
отложения с доказательством риска.

## п.23 Мониторинг — список готов, аккаунты НЕ созданы (блокер владельца)

Основной HetrixTools Free + страховка UptimeRobot Free (п.42 списка).
Keyword-мониторинг обязателен: голый HTTP 200 не ловит заглушку Pages
и `{"ok":false}`. Мониторы:

| # | Цель | Проверка | Keyword |
|---|------|----------|---------|
| 1 | Сайт | GET https://blitz-stats.pages.dev/ | `Blitz Stats` |
| 2 | Приёмник отчётов | GET https://blitz-stats-error-reports.atomscar1.workers.dev/health | `"ok":true` |
| 3 | AI-шлюз | GET https://blitz-stats-ai.atomscar1.workers.dev/health (если эндпоинт есть; иначе keyword на ответе /ai/advise нельзя — нужен /health в Worker) | `"ok":true` |
| 4 | Лицензии/триал | GET <license-worker>/health | `"ok":true` |
| 5 | Канал OTA | GET https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/latest.yml | `version:` |
| 6 | Подпись канала | GET .../main/latest.yml.sig | не пустой, HTTP 200 |
| 7 | Heartbeat снапшотов | ping после ежедневного снапшот-джоба 03:00 | — |

Шаг владельца (15 мин): зарегистрировать HetrixTools + UptimeRobot,
прочитать Terms HetrixTools про «demo/trial» на Free, завести 6
мониторов + heartbeat, алерты в Telegram/Discord. Логин в дашборд
HetrixTools раз в 90 дней, иначе Free отключат.

## п.26 Socket — блокер аккаунта

OSV-Scanner уже в CI (security-extra.yml). Socket Free существует
(1 seat, 1000 сканов/мес), но ставится GitHub App-ом из аккаунта
владельца — шагом в workflow без аккаунта не делается. Шаг владельца:
установить Socket GitHub App на Atomscar/blitz-stats-releases.

## п.29 D1 Time Travel + export в R2 — план, prod не тронут

- Time Travel включён в D1 по умолчанию (30 дней на Workers Paid,
  7 дней на Free — проверить тариф владельца перед опорой).
- Ночной export: cron-Worker или GitHub Action с wrangler
  `d1 export <db> --remote --output backup.sql` → R2 bucket
  `blitz-backups` с lifecycle 30 дней. Нужны: R2 bucket, API-токен
  с правами D1 read + R2 write в GitHub Secrets. Деплой — владелец.
- Восстановление: `wrangler d1 time-travel restore` на время до
  инцидента; сначала всегда export текущего состояния.

## п.30 WAF rate-limit

- workers.dev: WAF-правила Cloudflare не применяются — только
  in-Worker лимиты. Уже есть: приёмник отчётов (60–100/день/IP),
  скелет приёмника дампов (20/день/IP через KV, tools/crash-receiver).
- Свой домен появится — 1 бесплатное WAF rate-limit правило на
  /report и /crash. Конфиг Cloudflare не деплоился.

## п.39 Queues/KV/Cache API — план

- KV: rate-limit счётчики (уже в скелете п.31), кэш flags.json на
  стороне канала не нужен (raw GitHub).
- Queues: приёмник отчётов при росте — очередь между POST и D1,
  сейчас прямой insert выдерживает текущий объём; вводить при
  429 от D1, не раньше.
- Cache API: ответы AI-шлюза на одинаковые промпты — только после
  замера повторных промптов; без замера не вводим.

## п.21 better-sqlite3 — ОТЛОЖЕНО с доказательством риска

Не внедрено. Причины: (1) нативный модуль — пересборка под Electron
45 ABI в CI, prebuilds под win32-x64 Electron могут отсутствовать,
сборка из исходников требует Python+MSVC на раннере; (2) smoke только
на реальном Windows — падение нативного модуля = приложение не
стартует у всех (класс 2.2.6); (3) текущая боль закрыта без БД:
store атомарный (tmp+fsync+rename, 2.2.7) + checksum + .bak (п.37
этого пакета), снапшоты периодов считаются. Выгода SQLite (запросы
по периодам) не доказана замером: store ≤8 МБ, парсинг при старте
не является узким местом по логам запуска. Пересмотр — после замера
старта на реальном ПК и прототипа за флагом в отдельной ветке.

## п.32 electron-vite — ОТЛОЖЕНО

Миграция сборщика ради bytecode: bytecode не является защитой
(jscd декомпилирует, см. п.43 списка), а переезд трогает упаковку,
fuses, integrity-манифест и smoke — риск класса «установщик не
стартует» без доказанной выгоды. Текущая сборка (electron-builder +
minify-stage) работает и проверена релизами 2.2.6/2.2.7.

## п.34 release-please — НЕ внедрять автопубликацию

Релиз завязан на: Ed25519-подпись канала после генерации latest.yml,
зелёный smoke на Windows до переключения канала, ручной контроль
stagingPercentage. release-please автоматизирует PR/теги, но наш
gate (smoke → подпись → канал) он не заменяет, а второй источник
версии рядом с version.json/package.json — риск рассинхрона
(урок version-sync). Чейнджлог уже ведётся changelog.json.

## п.35 electron-store — замена НЕ доказана

Текущий store: атомарная запись + fsync + .bak + карантин + checksum
(п.37) + миграции с guard + шифрование ключей safeStorage.
electron-store даёт то же самое минус наши .bak/карантин/checksum и
плюс зависимость. Выгоды нет, миграция формата — риск потери
настроек у пользователей.

## п.40 Argos — блокер аккаунта, второй эшелон

Free Hobby существует: 5000 скриншотов/мес, коммерческое
использование разрешено (проверено поиском 12 Dec 2026). Но нужен
аккаунт + токен в CI. Первый эшелон закрыт локальным Playwright
toHaveScreenshot (п.20) без сервисов. Argos — если понадобится
review-UI диффов; шаг владельца: аккаунт argos-ci.com + ARGOS_TOKEN.

## п.24 electron-log — свой логгер вместо зависимости

Единый формат main+renderer+updater (stability.js formatLogLine),
ротация log-rotate.js, scrub секретов redactSecrets. electron-log
дал бы то же + зависимость в установщике; не взят.
