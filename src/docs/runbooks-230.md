# Runbooks и PRR Blitz Stats 2.3.0 (ППРОЦ6/8)

Локально 13 Dec 2026, без пуша/деплоя/OTA. Красный гейт = стоп,
SKIP не зелёный. Каждый инцидент: фиксация в приватном журнале,
причина, новый гейт (escape без гейта не закрывается).

## PRR (production readiness review) перед релизом

- [ ] gate/all зелёный на main (exe и web), required check в
      настройках репозитория = `gate/all` (владелец, браузер).
- [ ] Аттестации provenance+SBOM проверены `gh attestation verify`
      до переключения канала; сломанная аттестация = канал не трогаем.
- [ ] AV-гейт зелёный, SHA-256 установщика и Portable совпадают с
      релизом, root latest.yml — абсолютные URL.
- [ ] Smoke на реальном ПК владельца (свежий профиль, дефолты),
      buyer-audit без мёртвых контролов.
- [ ] Stryker: ночной замер записан, break поставлен по замеру
      (`process-gates230 --stryker-break`), дальше только вверх.
- [ ] Libyears/EOL аудит свеж (`--libyears` по реестру дат),
      просроченных карантинов flaky нет, retries=0.
- [ ] Откат готов: предыдущий релиз и latest.yml известны, время
      отката измерено на rehearsal, не оценено.

## Runbook: плохой OTA-релиз

1. Канал не переключать дальше; root latest.yml вернуть на
   предыдущую рабочую версию (абсолютный URL релиза).
2. Не удалять плохой релиз до разбора: логи `[BOOT]`, updater.log,
   первая реальная ошибка, а не гипотеза.
3. Фикс — новая версия, не перезапись артефакта той же версии.
4. Постмортем в журнал + гейт, который поймал бы дефект.

## Runbook: gate/all красный / skipped

Skipped/cancelled в needs = красный вердикт, а не «прошло».
Смотреть упавшую джобу, не перезапускать всё вслепую; flaky —
карантин с владельцем и сроком ≤7 дней или фикс, retries не
поднимать.

## Runbook: аттестация не верифицируется

Канал не переключать. Проверить: subject — тот же файл, что в
релизe (SHA-256), predicate provenance и CycloneDX SBOM оба,
repo в verify тот же. Переаттестация чужого артефакта запрещена:
собирать заново в CI.

## Runbook: AI-шлюз / LLM советы деградировали

Локальный анализ — честный fallback с пометкой, не тихая подмена.
Red-team/eval гейт (`advice-eval230`, process-gates red-team)
красный = онлайн-советы не выпускать. Инъекции в никах/танках —
данные, не инструкции; выдуманные цифры режет validateAdvice.

## Runbook: CSP-репорты после enforcing

Смотреть report-uri приёмник: новый легитимный origin добавляется
в политику с тестом, `unsafe-eval` не добавляется никогда.
Строгая Report-Only без unsafe-inline показывает путь снятия
unsafe-inline: инлайн-скрипты во внешние файлы по одному.

## Naive-user раунды (ППРОЦ6, с владельцем)

Протокол: человек без контекста, свежий профиль, задачи —
установить, ввести ключ, найти сессию/технику, понять виджет.
Наблюдатель молчит, фиксирует время и тупики; каждый тупик =
дефект в очередь с гейтом/подписью UI. Раунд без владельца и
живого человека не заявляется выполненным.

## Support mining (ППРОЦ8)

Каждое обращение: категория, владелец, ссылка на гейт/фикс.
Класс с ≥3 обращениями без гейта — красный
(`process-gates230 supportMining`). Раз в неделю: топ классов,
новые классы в очередь, закрытые — с proof.

## Bus-factor drill (ППРОЦ8)

Критичные системы (OTA-канал, лицензионный сервер, AI-шлюз,
релизная сборка): владелец + runbook обязательны, один владелец
без runbook = красный (`busFactor`). Drill: второй человек по
runbook делает откат канала и проверку аттестаций на тесте;
время и дыры в runbook фиксируются.

## Host-impact виджета (ППРОЦ6)

Бюджет в `tools/budgets.json` hostImpact: опрос ≥1000 мс,
idle-CPU ≤1%, память виджета ≤150 МБ, обновление ≤16 мс.
Замер — на Windows ПК владельца во время игры (цель ≠ замер,
поле measuredOn честно называет статус, measured=false до замера;
measured=true без даты гейт не пропускает).

## Реестры процессных гейтов (ППРОЦ1/8)

- `tools/flaky-quarantine230.json` — карантин при retries=0:
  владелец + срок ≤7 дней, просрочка = красный checkTree.
- `tools/deps-registry230.json` — прямые зависимости для
  Libyears/EOL: дрейф имён/версий от package.json красный; даты
  релизов заполняет ночной аудит из реестра npm (офлайн null,
  не выдуманные), после заполнения libyears гейтит по бюджету.
- `tools/process-registries230.json` — support mining и
  bus-factor: класс обращений ≥3 без gateRef и критичная система
  с одним владельцем без runbook красные в checkTree.
- Minidump evidence bundle (ПRUN1, A15): дамп + stackwalk.txt +
  версия Electron + `.sym` символы ровно версии дампа с SHA-256 и
  сверкой MODULE debug_id в манифесте; без символов, с чужой
  версией или чужим debug_id — не зелёный. Настоящий
  minidump-stackwalk 0.26.0 прогнан локально на синтетическом MDMP
  (символикация blitz_main); `--symbols-path` — файл .sym, не
  каталог. Реальный дамп и символы Electron — Windows ПК владельца.
- Quint/Alloy (ПФАЗЗ7, A15): модели `tools/models230/`, JS-зеркало
  trace-validation переигрывает действия, сверяет паритет с Quint и
  исчерпывающе обходит достижимые состояния (BFS). Quint 0.35.0 и
  Alloy 6.2.0 + Temurin 21 прогнаны локально в A15; ночной workflow
  (fuzz-nightly230) повторяет тем же пином.

## Волна A15: process-гейт внутри gate/all (13 Dec 2026)

- `gate/all` (exe и web) включает process-джобу: check-tree,
  синхронизация needs с EXPECTED_JOBS вердикта, reusable-гейты с
  workflow_call, без paths/continue-on-error; skipped/cancelled
  итоговый вердикт краснит, merge_group проходит тот же чек.
  Required check в настройках репозитория — владелец в браузере,
  первый живой CI после пуша — остаток, локально не заявляется.
- Change-size: PR/merge_group с риском high красный
  (`--change-size` по git diff --numstat), push в main — warn-only.
- Test health: unit-джоба гейтит TAP (`--test-health`), retries=0,
  карантин flaky ≤7 дней с владельцем, просрочка красная.
- Libyears/EOL: `process-nightly` заполняет даты из реестра npm
  (`--fill-libyears`, без ключей и пуша) и гейтит по бюджету;
  заполненный реестр — артефакт, EOL npm не даёт (ручное поле).
- CSP web: enforcing + ратчет инлайна (baseline 14 на 13 Dec 2026,
  `tools/csp-inline-baseline230.json`); рост красный, при нуле
  инлайна unsafe-inline обязан уйти из enforcing. Остаток —
  вынос 7 инлайн-скриптов и 7 обработчиков во внешние файлы.
- PRR/naive-user/bus-drill/support: машинный реестр
  `tools/process-registries230.json` с reviewedAt (старше 45 дней
  красный); naive-user раунд и bus-drill честно «не выполнен» до
  живого человека/второго исполнителя, вакуум зелёным не считается.
- Stryker break: pending в реестре до первого ночного замера;
  ночь с break=null красная, после замера break=floor(score)-5,
  дальше только вверх.
- Lefthook: biome по staged-файлам от корня, `lefthook validate`
  в process-джобе; установка хуков —
  `src-build/node_modules/.bin/lefthook install` из корня.
