# Раздел А4 (П4): блокеры и честные отложения

- п.65 PR-Agent / Open Code Review: скелеты готовы (.pr_agent.toml,
  .github/workflows/pr-agent.yml.example). Блокер: ключ модели в
  GitHub Secrets — владелец. В прод без владельца не включаем.
- п.73 приёмник: клиентская форма и голосование работают через
  существующий диагностический канал; воркер+D1 — скелет
  (tools/feedback-receiver/), деплой — владелец.
- п.74 GitHub Discussions: включается только в настройках репозитория
  владельцем (Settings → General → Features → Discussions). Форма в
  приложении уже есть (п.73), внешних ссылок в UI нет.
- п.83 SonarQube Cloud Free: скелет sonar-project.properties.example.
  Блокер: аккаунт владельца; LOC src без node_modules — см. отчёт П4
  (лимит free 50k LOC на приватный проект не проверен без аккаунта).
- п.85 Starlight: статей справки 8 (<20) — отложено до 20+ статей,
  критерий из списка соблюдён; справка в приложении + Pagefind на
  сайте закрывают поиск сейчас.
- п.86 DIY-рефералка: только после решения владельца по Pro. План:
  Workers+D1, код приглашения в приложении, награда — только после
  решения о Pro-модели; сейчас кода нет сознательно.
- п.76 tsc strict: shared уже на tsc; src — CJS без типов, strict
  даст тысячи ошибок без пользы до постепенной типизации модулей.
  Проба и числа — в отчёте П4.
- п.77 TypeScript 7 typecheck: только рядом с TS6 после релиза;
  локальная проба — в отчёте П4, в сборку не встраиваем.
- п.78 oxlint: кандидат, проба локально; Biome остаётся основным.
- п.79 vite-plugin-electron: сборка electron-builder работает и
  проверена релизами; миграция ради лёгкости — риск OTA, отложено
  до отдельной ветки с полным дымом.

## Числа локальных проб (12 Dec 2026)

- п.57: git-cliff/Changesets не ставим — единственный источник
  src/changelog.json + sync-скрипт + тест синхронизации с версией
  (section-a4.test.cjs). Ручной шаг релиза не добавляется.
- п.59 Knip: конфиг починен (workspaces), прогон чистый: 0 находок.
  Экспорты CJS-модулей Knip не видит через namespace — ignoreIssues
  exports для src/*.js, мёртвых файлов нет.
- п.66 electron-reloader: лицензия не подтверждена — не ставим,
  свой src/tools/dev-reload.cjs.
- п.70 eslint-plugin-security 3.0.1 + eslint 9.39.1, src/*.js:
  610 находок (442 detect-object-injection, 148 non-literal-fs,
  17 unsafe-regex, по 1 non-literal-require/regexp) — в основном шум
  CJS-стиля; не гейт до разбора, конфиг eslint.security.config.cjs.
- п.76 tsc 6.0.3 strict+checkJs на одном section-a4.js: 92 ошибки
  (implicit any) — strict на весь src сейчас неподъёмен без JSDoc-
  типизации; shared остаётся на tsc без strict.
- п.77 TS7: @typescript/native-preview 7.0.0-dev запускается
  локально; в сборку не встраиваем до релиза TS7.
- п.78 oxlint 1.0.0 на новых файлах: 0 ошибок, 10 warnings за 18 мс —
  кандидат на быстрый прогон, Biome основной.
- п.83 LOC: src/*.js = 31022 строки (без renderer/node_modules) —
  в лимит Sonar free 50k укладывается, блокер только аккаунт.
- п.84 njsscan 1.0.2 на section-a4+ocr-utility: 1 WARNING regex_dos
  (ложный, regex заякорен) — чисел ради гейта нет.
- п.61 axe локально (Electron/xvfb, welcome-экран): 0 critical/
  serious, 1 moderate page-has-heading-one.
- п.72 бенчмарк Linux/xvfb: медиана 1812 мс (6/7 запусков), бюджет
  linux 8000 мс; Windows-число — только на реальном ПК/раннере.
