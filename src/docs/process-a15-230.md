# Волна A15 CI/process 2.3.0 — отчёт (13 Dec 2026)

Локально, без пуша/релиза/деплоя/OTA, без секретов и денег.
Очередь и реестр не трогались. Польского нет, кроме идентификаторов.

## Что было частично и где был false-green

- Process-гейт жил только в lefthook: в CI его не было.
- `--change-size` был заявлен в шапке, но в CLI отсутствовал.
- Libyears: даты null и ни одного workflow заполнения/гейта.
- CSP web enforcing с unsafe-inline без ратчета инлайна.
- Lefthook: biome staged_files из src-build (пути от корня не сходятся).
- PRR/naive-user/bus-drill/support: документы и пустые реестры без
  машинной свежести и честного статуса.
- Stryker config в комментарии звал npx вместо devDeps.

## Сделано

1. ПSKILL6: gate/all exe (8 джоб) и web (6 джоб) с process-джобой;
   needs синхронизирован с EXPECTED_JOBS вердикта тестом и
   checkTree; merge_group есть, paths/continue-on-error запрещены
   гейтом; reusable-гейты проверены на workflow_call; skipped/
   cancelled/failure/unknown/пустой/отсутствующая/лишняя джоба —
   красный вердикт (негативные контроли в proof).
2. ППРОЦ1: process-джоба в CI (check-tree, lefthook validate,
   change-size); lefthook biome от корня; ast-grep/stryker/lefthook
   запинены в devDeps и lockfile (версии локально: 0.51.3/10.1.1/2.3.2);
   retries=0 + карантин ≤7 дней с владельцем (exe и web);
   CSP enforcing + ратчет инлайна web (baseline 14 = 7 скриптов +
   7 обработчиков), строгая Report-Only без unsafe-inline;
   Stryker break pending в реестре, ночь с break=null красная;
   пункты ПГЕЙТ/ПРЕЛ добавлены в RELEASE-CHECKLIST, включая
   браузерную загрузку workflow владельцем и незатирание daily
   snapshots/root latest.yml.
3. ППРОЦ6: LLM eval (advice-eval230) и red-team векторы в proof;
   host-impact бюджет с потолками и честным measured=false;
   naive-user и PRR — машинный реестр с reviewedAt, статусы
   «не выполнен» не маскируются; runbooks дополнены волной A15.
4. ППРОЦ8: libyears заполнение из реестра npm
   (`process-ci230 --fill-libyears`, без ключей) + process-nightly
   schedule и гейт по бюджету, артефакт без пуша; test-health по
   TAP в unit-джобе; change-size CLI по numstat (high красный в
   PR/merge_group, warn-only на push main); support mining и
   bus-factor реестры с ревью ≤45 дней и статусом drill.

## Proof дважды (оба прогона одинаковые)

- check-tree: OK.
- exe тесты process-ci/process-gates/ci-gates/advice-eval:
  87 pass, 0 fail, 0 skipped — дважды.
- web process-web230: OK, инлайн 14; тесты 4 pass — дважды.
- Вердикты exe/web: all-success зелёный, skipped/cancelled/
  failure/unknown/пустой/missing/extra красные — дважды.
- YAML всех workflow exe и web gate-all парсится; biome изменённых
  файлов чист; lefthook validate exit 0 (локально не git-дерево,
  в CI checkout настоящий).

## Честный остаток (не закрыто локально)

- Первый живой CI после пуша и required check `gate/all` в
  настройках обоих репозиториев — владелец/пуш; workflow-пуш
  отдельно, сейчас не делался.
- Stryker break: первый ночной замер не выполнен, break=null с
  pending-статусом; после замера floor(score)-5, только вверх.
- Libyears: даты заполнит первый process-nightly; локально
  офлайн-даты не выдумывались, EOL npm не даёт (ручное поле).
- CSP: unsafe-inline остаётся, пока инлайн 14 не вынесен во
  внешние файлы; ратчет не даст вырасти и заставит убрать
  unsafe-inline при нуле.
- Naive-user раунд, bus-factor drill, host-impact замер на
  Windows ПК владельца — не выполнены, статусы честные.
- actionlint локально нет: SKIP, не PASS.
