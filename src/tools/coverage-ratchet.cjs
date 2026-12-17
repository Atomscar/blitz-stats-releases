// coverage-ratchet.cjs — ПТ1 (2.3.0): покрытие unit-тестов встроенным
// node --experimental-test-coverage (lcov-репортёр), без monocart и
// новых зависимостей: monocart merged coverage требует V8-дампов и
// пакета в дереве; встроенный lcov даёт тот же ратчет бесплатно.
// Потолок — baseline в coverage-baseline.json, падение ниже = FAIL,
// рост = повод поднять baseline. Нет lcov/пустой = FAIL (не skip).
// Получение lcov: node --experimental-test-coverage
//   --test-reporter=lcov --test-reporter-destination=coverage.lcov
//   --test "tools/*.test.cjs"
// Проверка: node tools/coverage-ratchet.cjs --lcov coverage.lcov
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function parseLcov(text) {
  // П25CR-QE04: записи по файлам; дубль SF не двоит объём, LH>LF —
  // битый lcov (percent не выше 100, checkCoverage красный).
  const byFile = new Map();
  let cur = null;
  let invalid = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.startsWith('SF:')) {
      cur = { lf: 0, lh: 0 };
      const name = line.slice(3);
      if (byFile.has(name)) invalid = true;
      else byFile.set(name, cur);
      if (byFile.get(name) !== cur) cur = byFile.get(name);
    } else if (line.startsWith('LF:') && cur) cur.lf = Number(line.slice(3)) || 0;
    else if (line.startsWith('LH:') && cur) cur.lh = Number(line.slice(3)) || 0;
    else if (line.startsWith('end_of_record')) cur = null;
  }
  let linesFound = 0;
  let linesHit = 0;
  for (const rec of byFile.values()) {
    if (rec.lh > rec.lf) invalid = true;
    linesFound += rec.lf;
    linesHit += Math.min(rec.lh, rec.lf);
  }
  return {
    files: byFile.size,
    linesFound,
    linesHit,
    invalid,
    percent: linesFound ? Math.min(100, (linesHit / linesFound) * 100) : null,
  };
}

function checkCoverage(stats, baseline) {
  if (!stats || stats.percent == null || !stats.files)
    return ['coverage: lcov пуст или без файлов — покрытие не доказано'];
  const problems = [];
  if (stats.invalid)
    problems.push('coverage: lcov битый (дубль SF или LH>LF) — покрытие не доказано');
  // П25CR-QE04: объём сверяется с baseline: обрезанный lcov из пары
  // файлов не зеленит процент. Пол объёма — 90% baseline.
  if (baseline && baseline.files && stats.files < Math.floor(baseline.files * 0.9))
    problems.push(
      'coverage: файлов ' + stats.files + ' < 90% baseline ' + baseline.files + ' — lcov обрезан',
    );
  if (baseline && baseline.linesFound && stats.linesFound < Math.floor(baseline.linesFound * 0.9))
    problems.push(
      'coverage: строк ' +
        stats.linesFound +
        ' < 90% baseline ' +
        baseline.linesFound +
        ' — lcov обрезан',
    );
  if (problems.length) return problems;
  if (stats.percent + 1e-9 < baseline.floorPercent)
    return [
      'coverage: строки ' +
        stats.percent.toFixed(2) +
        '% < пола ' +
        baseline.floorPercent +
        '% (baseline от ' +
        baseline.measuredAt +
        ')',
    ];
  return [];
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const lcovPath = get('--lcov');
  if (!lcovPath) {
    console.error('::error::coverage-ratchet: нужен --lcov <файл>');
    process.exit(2);
  }
  const baseline = JSON.parse(
    fs.readFileSync(get('--baseline') || path.join(__dirname, 'coverage-baseline.json'), 'utf8'),
  );
  const stats = parseLcov(fs.readFileSync(lcovPath, 'utf8'));
  console.log(
    'coverage: файлов ' +
      stats.files +
      ', строк ' +
      stats.linesHit +
      '/' +
      stats.linesFound +
      ' = ' +
      (stats.percent == null ? '—' : stats.percent.toFixed(2) + '%'),
  );
  const problems = checkCoverage(stats, baseline);
  for (const p of problems) console.error('::error::' + p);
  if (problems.length) process.exit(1);
}

module.exports = { parseLcov, checkCoverage };
