# Security-гейты 2.3.0 (ПСЕК/ПTRUFFLE/ПOPENGREP/ПDAST9)

Локально реализовано, пуш/деплой — владельцем. SKIP не считается зелёным.

- `security-gates230.cjs`: SHA-пины actions, continue-on-error только по
  `.github/coe-allowlist.json` с датой истечения, dependabot+cooldown 7 дней,
  `.gitleaks.toml` в корне скана с якорными allowlist-путями, OSV/install/
  deprecated allowlist с датами, OpenAPI, wrangler [vars] без секретов,
  inline innerHTML-ратчет, запрет дублей *.orig/*.raw, main.js против
  --max-target-bytes, [TEST]-лог без значения ключа.
- `.semgrep/taint-blitz.yml`: 6 taint-правил границ (WG-ключ→лог,
  ник→innerHTML, replay-путь→fs, IPC→shell, update-URL→open, секрет→ответ)
  с valid/invalid фикстурами `.semgrep/taint-tests/`.
- `security-nightly.yml`: PR+nightly, semgrep из hash-пинов, taint test+scan
  (--error, max-target 3 МБ), OSV по всем lockfile, npm audit signatures,
  gitleaks с явным конфигом.
- `.github/openvex.json`: VEX-статусы allowlisted уязвимостей со сроком пересмотра.
- Установщик: admin (RequestExecutionLevel admin) — осознанное решение,
  per-user расхождение закрыто явно: HKCU-пути только читаются/чистятся как
  призрачные, запись — HKLM; PowerShell-шаг — абсолютный путь, -NoProfile
  -NonInteractive, timeout 10 с; makensis >= 3.11 гейтится build-makensis.cjs.
- ASAR-integrity fuse выключен осознанно до ручной проверки на реальном
  Windows (хэш заголовка после pack-asar + tamper-тест); остальные fuses
  read-back проверяются fuses-readback.yml.
- Остаток владельцу/будущему: Socket/GuardDog/Scorecard/Harden-Runner/
  poutine/ScanCode/Grype/Retire/BinSkim (нет SHA-пинов/аккаунтов в дереве),
  ZAP по preview, апгрейд транзитивных уязвимых цепочек, asar-integrity fuse.
