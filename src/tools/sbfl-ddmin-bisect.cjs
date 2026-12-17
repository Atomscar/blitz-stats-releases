// sbfl-ddmin-bisect.cjs — methods36-C M28: SBFL ранжирование
// (Ochiai/Tarantula по per-test coverage), ddmin delta debugging
// минимизация конфига/журнала, git bisect run harness.
// SBFL вход: [{file, passedCover, failedCover, totalPassed, totalFailed}]
// ddmin вход: список элементов + предикат «баг воспроизводится».
'use strict';

function sbflRank(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((r) => {
      const ef = r.failedCover || 0;
      const ep = r.passedCover || 0;
      const nf = Math.max(0, (r.totalFailed || 0) - ef);
      const ochiai = ef + nf === 0 || ef + ep === 0 ? 0 : ef / Math.sqrt((ef + nf) * (ef + ep));
      const tarantulaDenom =
        (r.totalFailed ? ef / r.totalFailed : 0) + (r.totalPassed ? ep / r.totalPassed : 0);
      const tarantula =
        tarantulaDenom === 0 ? 0 : (r.totalFailed ? ef / r.totalFailed : 0) / tarantulaDenom;
      return { file: r.file, ochiai, tarantula };
    })
    .sort((a, b) => b.ochiai - a.ochiai);
}

// Классический ddmin (Zeller): минимальное подмножество, на котором
// предикат ещё истинен. Предикат может быть async.
async function ddmin(items, predicate) {
  let list = Array.isArray(items) ? items.slice() : [];
  if (!(await predicate(list))) return list;
  let n = 2;
  while (list.length >= 2) {
    const chunk = Math.ceil(list.length / n);
    let reduced = false;
    for (let i = 0; i < list.length; i += chunk) {
      const candidate = list.slice(0, i).concat(list.slice(i + chunk));
      if (candidate.length && (await predicate(candidate))) {
        list = candidate;
        n = Math.max(2, n - 1);
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (n >= list.length) break;
      n = Math.min(list.length, n * 2);
    }
  }
  return list;
}

// Harness для git bisect run: скрипт возвращает 0 (good) / 1 (bad) /
// 125 (skip — коммит не собирается). Команда теста — аргумент.
function bisectHarnessScript(testCommand) {
  return [
    '#!/bin/sh',
    '# git bisect run harness (methods36-C M28): 0=good 1=bad 125=skip',
    'set -u',
    'if ! node --check main.js >/dev/null 2>&1; then exit 125; fi',
    String(testCommand || 'node --test tools/'),
    'code=$?',
    'if [ "$code" -eq 0 ]; then exit 0; fi',
    'exit 1',
    '',
  ].join('\n');
}

if (require.main === module) {
  if (process.argv[2] === '--bisect-harness') {
    process.stdout.write(bisectHarnessScript(process.argv[3]));
  } else {
    console.error('usage: node tools/sbfl-ddmin-bisect.cjs --bisect-harness "<test command>"');
    process.exit(2);
  }
}

module.exports = { sbflRank, ddmin, bisectHarnessScript };
