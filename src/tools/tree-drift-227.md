# Дрейф деревьев живое ↔ стейджинг — аудит пакета 5б (2.2.7, 12 Dec 2026)

Живое: `blitz-stats-exe-v2/src-build/`. Стейджинг: `blitz-stats-release-2.2.4/releases-repo/src/`.

## main.js — приведён к идентичности
Был на ~385 строк короче в стейджинге. Разбор diff:
- Продуктовое из живого портировано в стейджинг: срок ключа
  (expiresAt/licenseLastServerTime/resolveKeyExpiry, сообщения активации),
  виджет `focusable:false` + `showInactive()`, IPC
  `toggle-widget-clickthrough`, дефолт `widgetClickThrough:false`,
  импортный expiresAt. Зависимости синхронизированы вместе:
  `server-license-v2.js`, `hwid-license.js` (строка 'expired'),
  `renderer/index.html` (UI срока ключа, max-height панели, updMsg).
- Тестовое: в стейджинге не было WDEF-харнесса, WSTAB был короче —
  теперь харнессы одинаковы (main.js байт-идентичен).
- `require('node:perf_hooks')` из стейджинга принят в живое.

Итог: `main.js`, `package.json` (build.files 87 паттернов),
`self-check.js`, `quests.js`, `farm.js`, `trend.js`, `diagnostics.js`,
`server-license-v2.js`, `hwid-license.js`, `renderer/index.html`
байт-идентичны в обоих деревьях.

## Остающиеся расхождения (осознанные, не продуктовый дрейф)
- `changelog.json`: стейджинг полнее (релизные записи) — синхронизация
  при выпуске, не в этом пакете.
- `replay-parser.js`, `trial-client.js`: только форматирование (biome).
- `tools/pack-asar.js`, `tools/minify-stage.js`, `tools/make-latest-yml.js`,
  `tools/sign-latest-yml.js`, `tools/test-offline-assets.js`: CI-варианты
  стейджинга vs локальные живого; проверка полноты упаковки
  (`tools/pack-completeness.js`) одинакова и запускается в обоих.
- Только в живом: `main.js.orig`, `dev-app-update.yml`, media-generation
  JSON (исключены из упаковки), локальные инструменты/тесты
  (`generate-key.js`, `fix-icon.js`, `stamp-exe-icon.js`,
  `ideas-exe-selftest.js`, `hwid-wiring.test.cjs`,
  `license-duration.test.cjs`, `email-template.txt`, лог).
- Только в стейджинге: `tools/verify-release-channel.js` (CI).
- `package-lock.json`: разные деревья зависимостей (в стейджинге нет
  node_modules до npm ci в CI).
