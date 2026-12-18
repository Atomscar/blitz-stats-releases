# Фаззинг и тестирование 2.3.0 (ПТ1, ПФАЗЗ1/3/4/6/7)

Красный = стоп, SKIP (нет инструмента) не зелёный: гейты возвращают
exit 3, а не притворяются пройденными. Baseline не поднимается без
разбора каждой находки. Секреты в вывод не попадают (scrub оракулов).

## Пины инструментов

| Инструмент | Пин | Где гоняется |
|---|---|---|
| Schemathesis | 4.35.3 (pip) | license-server `dast/run-workers-gates.cjs`, localhost/Miniflare |
| autocannon | 8.0.0 (npm) | там же, `/health`, пороги errors=0/non2xx=0/p99<2000мс |
| Regexploit | pip `regexploit` | `tools/redos-gate230.cjs` по всем regex-литералам дерева |
| fast-check | 4.11.0 (devDependency) | `tools/scheduler230.test.cjs` |
| Gremlins.js | 2.2.0 | ночной workflow, `tools/gremlins230.js` |
| Quint | @informalsystems/quint 0.35.0 | `tools/models230/license-store.qnt` typecheck+run |
| Alloy | Analyzer + Java | ночной CI, `tools/models230/license-store.als` |
| Jazzer.js | @jazzer.js/core 2.1.0 | спайк: OSS архивирован, в зависимости не добавляется |

## Jazzer.js спайк (ПФАЗЗ1)

Jazzer.js OSS архивирован upstream, поэтому движок не встраивается в
приложение и не становится обязательной зависимостью. Цель
`tools/jazzer-target230.cjs` совместима с Jazzer (`fuzz(data)`) и
одновременно гоняется обычным тестом мутатором со словарём/корпусом
`tools/fuzz-corpus230/`. Семантика — свои оракулы
`tools/fuzz-oracles230.cjs`: NaN/Inf, утечка секрета, выход пути за
корень, prototype pollution. Ночной CI может поставить Jazzer
отдельно и прогнать ту же цель coverage-guided.

## ReDoS (ПФАЗЗ3)

`redos-gate230.cjs` извлекает regex-литералы сканером (комментарии,
строки и деление не путаются с regex) и отдаёт Regexploit. Первый
прогон нашёл 11 кубических паттернов (starriness=3): YAML-парсинг
latest.yml (`(.*?)\s*$`), stagingPercentage, числовой хвост совета,
import/export в pack-spec-mask. Все переписаны на эквивалентные
линейные формы (`((?:\S(?:.*\S)?)?)\s*$` и т.п.), семантика захватов
сохранена, повторный Regexploit чист.

## Модели (ПФАЗЗ7)

Quint и Alloy описывают одну машину лицензии/store; JS-зеркало
`tools/trace-validate230.cjs` валидирует трассы и исчерпывающе
обходит достижимые состояния (BFS, A15). Alloy-модель A15 — настоящая
дизъюнкция переходов Quint (не факты-аксиомы): check доказывает
сохранение инварианта, поглощаемость Revoked/TrialExpired и
монотонность store. Quint 0.35.0 и Alloy 6.2.0 + Temurin 21
прогнаны локально в волне A15 (proof в отчёте волны); ночной CI
повторяет тем же пином. SKIP без инструмента зелёным не считается.
