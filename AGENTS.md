# AGENTS.md — Blitz Stats (зеркало releases-repo)

- Это staging-зеркало публичного репозитория канала: приложение — в `src/`
  (зеркало `blitz-stats-exe-v2/src-build/`), корень — файлы репозитория.
- Версия: `src/package.json` (сейчас 2.3.2 в дереве; канал для
  пользователей — 2.3.1, переключать только после зелёного smoke,
  гейта репутации и проверки на реальном ПК). Сборка — только в CI на windows-latest.
- OTA-канал: GitHub Releases `Atomscar/blitz-stats-releases`, root
  `latest.yml` — только абсолютные URL в files[].url.
- Ключ Wargaming и HWID: сырые значения никогда не логировать и не
  показывать пользователю; только SHA-256 хеши.
- Синхронизация с живым деревом exe-v2 — пофайлово для изменённых файлов;
  корневой `package.json` здесь — staging-сборка, не делегат exe-v2.
- Корневой `web-blitz.js` — vendored-копия канонического
  `blitz-stats-web/web-blitz.js` (нужна supply-chain/madge и knip entry);
  линтуется в web-репозитории по его biome-конфигу, поэтому здесь
  исключён из biome includes (`!web-blitz.js`): mirror-конфиг строже
  (noUnused* = error против warn в web) и давал 121–122 ложные для копии
  ошибки. Обновлять копированием из web, не править здесь.
