// stryker-diff.cjs — ПSKILL3-230: Stryker diff-only в PR + проверка
// отчёта. Command-runner не видит изменений тестов, поэтому scoped
// прогон в PR всегда с --force (не свежесть из incremental-кэша, а
// перепрогон изменённого), полный sweep ночью — тоже --force.
// Использование:
//   git diff --name-only <base>...HEAD | node tools/stryker-diff.cjs
//     -> печатает --mutate список (a.js,b.js) или пустую строку,
//        если изменённых файлов из mutate-скоупа нет (честный NONE
//        в workflow, не тихий пропуск гейта).
//   node tools/stryker-diff.cjs --check-report reports/mutation/mutation.json
//     -> отчёт обязан существовать, мутанты > 0; break из конфига
//        (когда включён по измерению) гейтит score. Пустой/битый
//        отчёт = exit 1, не зелёный false-green.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const CONFIG_PATH = path.join(__dirname, 'stryker.config.json');

function normalize(p) {
  let s = String(p || '')
    .trim()
    .replace(/\\/g, '/');
  // H-230: mirror-репозиторий — приложение в src/, живое дерево — src-build/.
  s = s.replace(/^\.\//, '').replace(/^(?:src-build|src)\//, '');
  return s;
}

// Изменённые пути (от корня репозитория или src-build) -> подсписок
// mutate-паттернов конфига в исходной форме (<модуль>; Stryker 10.x резолвит --mutate от cwd, ../ даёт 0 файлов — Ф57-M).
function scopedMutate(changed, mutateList) {
  const changedSet = new Set((changed || []).map(normalize).filter(Boolean));
  return (mutateList || []).filter((entry) => {
    const rel = normalize(String(entry).replace(/^\.\.\//, ''));
    return changedSet.has(rel);
  });
}

function reportVerdict(report, breakThreshold) {
  if (!report || typeof report !== 'object' || !report.files || typeof report.files !== 'object') {
    return { ok: false, note: 'mutation report: нет files — отчёт пуст или бит' };
  }
  let total = 0;
  let detected = 0;
  for (const file of Object.values(report.files)) {
    for (const m of file?.mutants || []) {
      total += 1;
      if (m.status === 'Killed' || m.status === 'Timeout') detected += 1;
    }
  }
  if (total === 0) return { ok: false, note: 'mutation report: 0 мутантов — прогон не доказан' };
  const score = Math.round((detected / total) * 10000) / 100;
  if (typeof breakThreshold === 'number' && score < breakThreshold) {
    return {
      ok: false,
      score,
      total,
      detected,
      note: 'mutation score ' + score + '% < break ' + breakThreshold + '%',
    };
  }
  return {
    ok: true,
    score,
    total,
    detected,
    note:
      'mutation score ' +
      score +
      '% (' +
      detected +
      '/' +
      total +
      ')' +
      (typeof breakThreshold === 'number' ? ', break ' + breakThreshold + '%' : ', break выключен'),
  };
}

function main() {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  if (process.argv[2] === '--check-report') {
    const reportPath = process.argv[3];
    if (!reportPath || !fs.existsSync(reportPath)) {
      console.error('[stryker] FAIL: нет mutation report: ' + (reportPath || '(пусто)'));
      process.exit(1);
    }
    let report;
    try {
      report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    } catch (e) {
      console.error('[stryker] FAIL: mutation report не JSON: ' + e.message);
      process.exit(1);
    }
    const verdict = reportVerdict(report, config.thresholds?.break);
    console.log('[stryker] ' + (verdict.ok ? 'OK ' : 'FAIL ') + verdict.note);
    process.exit(verdict.ok ? 0 : 1);
  }
  const fromArgs = process.argv.slice(2);
  const changed = fromArgs.length
    ? fromArgs
    : fs.readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const scoped = scopedMutate(changed, config.mutate);
  console.log(scoped.join(','));
}

if (require.main === module) main();

module.exports = { normalize, scopedMutate, reportVerdict };
