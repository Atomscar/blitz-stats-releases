# CI/гейты/инструменты 2.3.0 (очередь A: С3, С6–С15, С17, С18, ПТ1, ПСК1, sitemap)

Локально 13 Dec 2026, без пуша и без переключения канала. Релизный
путь (build-release/канал/latest.yml) не трогался.

## Что сделано

- **С3 изоляция агентов**: `tools/agent-worktree.cjs` (create/list/remove,
  ветка `agent/<пакет>`, карта владения доменов). Без `.git` честный
  отказ exit 2 — локальное дерево без репозитория не изолируется.
- **С6 CI-скорость**: concurrency + cancel-in-progress (только вне main)
  во всех exe-workflow и 7 web-workflow, где его не было; timeout-minutes
  везде (web security был без); paths-ignore docs-only в unit (в security
  намеренно нет — gitleaks ищет секреты и в .md; в gate/all нет —
  required check).
- **С7 ретраи**: `tools/ci-retry.cjs` — повтор только установочных
  команд (npm ci/install, pip install) и только при сетевом выводе;
  тесты/ассерты ретраить запрещено кодом (exit 2 до запуска).
  Внешний nick-fields/retry не понадобился. Флаки: Playwright
  retries=0 (строже «retry только помеченных» — ассерты не ретраятся
  никогда); упавшая job перезапускается `gh run rerun --failed`
  (только упавшие job, не весь сьют).
- **С8 диагностика**: `tools/ci-annotate.cjs` (TAP -> `::error file=,line=::`
  + таблица в $GITHUB_STEP_SUMMARY; needs-таблица gate/all, skipped
  честно не зелёный), `.github/problem-matchers/matchers.json` +
  add-matcher в unit/security. Playwright reporter github в web уже был.
- **С9 кэш**: setup-node cache npm по lockfile (exe: unit/security/
  gate-all/mutation/fuses/новые; web security), setup-python cache pip
  (semgrep), `cache-warm.yml` прогрев на main, restore-keys кэша
  браузеров Playwright (web; workers=2 уже был).
- **С10 матрица/параллельность**: buyer-audit матрица
  windows-2022+windows-2025 fail-fast:false; coverage-job параллельно
  code-quality без лишних needs; гейты gate/all и так параллельны
  (матриц у гейтов нет — fail-fast:true там дефолт GitHub и не нужен;
  needs только реальные зависимости).
- **С11 артефакт**: buyer-audit build once -> upload win-unpacked ->
  обе Windows-матрицы и fuses-readback берут тот же артефакт;
  unit.tap и отчёты гейтов — артефактами.
- **С12 buyer-audit**: `.github/workflows/buyer-audit.yml` (свежий
  профиль/дефолты — существующий buyer-audit-exe230, Playwright
  пин-версией во временный каталог CI) + `tools/screenshot-diff.cjs`
  (эталоны-манифест: размеры=FAIL, хэш=warning на ревью; манифест
  эталонов ещё не закоммичен — workflow честно предупреждает).
- **С13 esbuild**: полная миграция — отдельный пакет с откатом (по
  очереди); сейчас ратчет inline renderer
  (`tools/renderer-inline-ratchet.cjs`, потолок 811 679 байт замер
  13 Dec, 42 внешних скрипта) + compression:store только в дымовой
  сборке buyer-audit (С18), релизный установщик не трогается.
- **С14 флаги/canary**: rollout-логика уже в automation.js (ПА2);
  приёмник flags.json — пакет №16, здесь не дублировался.
- **С15 триаж**: `.github/ISSUE_TEMPLATE/triage.yml` — поля повторяют
  выход triageDiagnostics (signature/class/severity/proof).
- **С17 act**: `.actrc` (Linux-гейты в Docker); локально Docker нет —
  честный SKIP, Windows smoke act не эмулирует.
- **ПТ1**: coverage ратчет встроенным node lcov (замер полного unit:
  79,47% строк, 290 файлов; пол 78% в coverage-baseline.json) +
  job в code-quality.yml; ARIA-snapshot + emulateMedia-матрица
  (dark/light/reduced-motion/forced-colors) в web
  `tests/e2e/tests/aria-emulate.spec.js` (5/5 локально). MemLab-пилот
  уже был (memlab-heap-diff.cjs); monocart не тащили — встроенный
  lcov даёт тот же ратчет без зависимости.
- **ПСК1**: ast-grep уже в gate/all; jscpd@5.4.3 + dependency-cruiser
  @18.9.1 ратчетом (`code-quality.yml`, baseline: дубли exe 1,17%/
  107 клонов потолок 1,3%; циклы 9 + orphans 8 по правилам, рост =
  красный). Web jscpd: пин 4.0.2 был сломан (404
  @jscpd/sarif-reporter, проверено) -> 5.4.3 + threshold 1,75%
  (замер 1,56%/21 клон) вместо `|| true`. paths-фильтры нативные,
  dorny/paths-filter не понадобился.
- **Sitemap (ПСА1)**: генератор из canonical уже был; добавлен
  `--check` (байт-в-байт с диском) + шаг в ci-web; замер: 54 URL,
  seo-тесты 11/11.

## Проверки

- actionlint 1.7.7 локально (группа LX не ставила — поставлен в /tmp):
  exe и web workflow — exit 0. Поймал и исправлен: двоеточие в name
  unit-tests, вставка concurrency внутрь multi-key permissions
  pr-checks.
- `tools/ci-tools230.test.cjs`: 9/9 (retry/annotate/screenshot-diff/
  ратчеты/coverage/worktree).
- Реальные отчёты jscpd/dependency-cruiser/coverage через ратчеты —
  exit 0; biome ci изменённых файлов — exit 0.
- Не проверено: сами workflow на GitHub (пуша не было), buyer-audit
  на настоящем Windows, act (нет Docker), эталоны скриншотов.

## Осталось / решения владельца

- Пуш workflow (403/браузерная загрузка — отдельно), branch protection
  required check = gate/all.
- Дублирование прогонов: unit/security/semgrep бегут и standalone, и
  через gate/all; убрать standalone-триггеры можно только зная
  required checks в настройках репозитория.
- download-artifact@v4 тегом, не SHA (GitHub API rate-limited при
  написании) — workflow-hardening предупредит advisory.
- 9 циклов diagnostics/integrity в baseline — чинить доменным пакетом,
  ратчет не даст вырасти.
