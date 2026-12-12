// p7-coverage.cjs — п.91 (2.3.0): пирамида с честными порогами.
// Встроенное покрытие node (--experimental-test-coverage), без c8:
// прогоняет ядерные тесты, сверяет line% с tools/p7-thresholds.json.
// Запуск: node tools/p7-coverage.cjs   (exit 1 при провале порога)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Lib = require('./p7-lib.cjs');

function main() {
  const root = path.join(__dirname, '..');
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'p7-thresholds.json'), 'utf8'));
  const tests = cfg.tests.filter((t) => fs.existsSync(path.join(root, t)));
  const r = spawnSync(process.execPath, ['--experimental-test-coverage', '--test', ...tests], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    console.log(out.slice(-4000));
    console.log('[p7-coverage] FAIL: ядерные тесты красные, покрытие не считается');
    process.exit(1);
  }
  const verdict = Lib.coverageVerdict(Lib.parseCoverage(out), cfg.thresholds);
  for (const row of verdict.rows) {
    console.log(
      '[p7-coverage] ' +
        (row.pass ? 'OK  ' : 'FAIL') +
        ' ' +
        row.file.padEnd(24) +
        ' line%=' +
        (row.got === null ? 'нет данных' : row.got) +
        ' порог>=' +
        row.min,
    );
  }
  console.log('[p7-coverage] итог: ' + (verdict.ok ? 'пороги пройдены' : 'ПОРОГ ПРОВАЛЕН'));
  process.exit(verdict.ok ? 0 : 1);
}
if (require.main === module) main();
module.exports = { main };
