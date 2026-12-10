# Branch protection: обязательные проверки ветки main (чеклист настроек)
#
# УТОЧНЕНИЕ 10 Dec 2026 (поток 2): в releases-репо test.yml НЕ содержит job lint
# (Biome даёт 53 ошибки — гейт из lint убран, п.43). Обязательные проверки:
# test/shared-tests, test/version-sync, test/windows-install, gitleaks,
# security, osv (security-extra), channel-verify. В web-репо: playwright e2e,
# gitleaks, security, osv; job lint в test.yml веба — только после появления
# Vitest-инфраструктуры (п.4, часть unit — не готова).
#
# Файлом это НЕ настраивается — делается руками в настройках репозитория
# (Settings → Branches → Branch protection rule → main).
# Применяется к ОБОИМ репозиториям. Время: ~10 минут на репозиторий.
# Зачем: без этого красный тест или найденный секрет НЕ мешают мержу PR —
# workflows просто светятся красным, а код всё равно попадает в main
# (и в web-репо — сразу в деплой на Vercel).
#
# ## Atomscar/blitz-stats-releases (публичный)
#
# Branch protection rule для `main`:
# - [ ] Require a pull request before merging: ON
#       (прямые пуши в main запрещены; даже владельцу — через PR)
# - [ ] Require status checks to pass before merging: ON
#       Required status checks (выбрать из выпадающего списка ПОСЛЕ
#       первого прогона каждого workflow на PR — GitHub показывает
#       только уже запускавшиеся проверки):
#       - [ ] `test` / unit (Vitest + 16 real-bug — из test.yml)
#       - [ ] `test` / lint (Biome — из test.yml)
#       - [ ] `test` / version-sync (из test.yml)
#       - [ ] `test` / windows-install (из test.yml)
#       - [ ] `gitleaks` (отдельный workflow, этот пакет)
#       - [ ] `security` (Biome + gitleaks + audit, bug-tools security.yml)
#       - [ ] `osv` (OSV-Scanner + audit, deep-gap security-extra.yml)
#       - [ ] `channel-verify` (проверка живого канала, deep-gap)
#       - [ ] Require branches to be up to date before merging: ON
# - [ ] Require conversation resolution before merging: ON
# - [ ] Do not allow bypassing the above settings: ON
#       (без этого владелец может смержить красный PR одной галочкой)
# - [ ] Allow force pushes: OFF; Allow deletions: OFF
#
# ## Atomscar/blitz-stats-web (приватный)
#
# То же правило для `main`, но список проверок другой (web-набор):
# - [ ] Require a pull request before merging: ON
# - [ ] Require status checks to pass before merging: ON
#       - [ ] `test` / unit (Vitest + jsdom — из test.yml web)
#       - [ ] `test` / lint (Biome — из test.yml web)
#       - [ ] `test` / e2e (Playwright — из test.yml web)
#       - [ ] `e2e` (Playwright — отдельный workflow, этот пакет)
#       - [ ] `gitleaks` (отдельный workflow, этот пакет + patch)
#       - [ ] `security` (Biome + gitleaks, bug-tools security.yml web)
#       - [ ] `osv` (security-extra.yml web — OSV по lockfile, если есть)
#       - [ ] Require branches to be up to date before merging: ON
# - [ ] Require conversation resolution before merging: ON
# - [ ] Do not allow bypassing the above settings: ON
# - [ ] Allow force pushes: OFF; Allow deletions: OFF
#
# ## Порядок включения (важно)
#
# 1. Сначала файлы в репозиториях (INSTALL-EVENING.md §1–3) и первый
#    тестовый PR в каждом репо — иначе нужных проверок просто нет
#    в выпадающем списке GitHub (он показывает только уже запускавшиеся).
# 2. Потом включить required checks по спискам выше.
# 3. Проверить: открыть второй тестовый PR с заведомо падающим тестом
#    (например, временно сломать ассерт) — кнопка Merge должна быть
#    заблокирована до исправления. Откатить тестовую правку.
#
# ## Честная оговорка: Vercel
#
# Деплой сайта идёт через Vercel GitHub App и НЕ умеет ждать workflow:
# Vercel деплоит каждый мерж в main сам. Поэтому гейт для веба —
# ТОЛЬКО этот branch protection: пока PR не зелёный, он не мержится,
# а значит, и деплоя нет. Прямой пуш в main (минуя PR) обошёл бы
# и это — поэтому «Require a pull request» и «Do not allow bypassing»
# обязательны, а не желательны.
