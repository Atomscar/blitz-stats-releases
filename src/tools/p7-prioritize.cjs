// p7-prioritize.cjs — п.89 (2.3.0): приоритизация тестов по диффу.
// Изменённый модуль -> его тесты первыми по риску, остальные следом.
// Запуск: node tools/p7-prioritize.cjs [файл ...]
// Без аргументов берёт `git diff --name-only HEAD` (если git есть).
// Печатает порядок запуска; --run сразу запускает в этом порядке.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Lib = require('./p7-lib.cjs');

function allTests() {
  return fs
    .readdirSync(__dirname)
    .filter((n) => n.endsWith('.test.cjs'))
    .map((n) => n.replace(/\.test\.cjs$/, ''))
    .sort();
}
function changedFromGit() {
  const root = path.join(__dirname, '..');
  const r = spawnSync('git', ['diff', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return [];
  return r.stdout
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
function plan(changed) {
  const tests = allTests();
  const ranked = Lib.prioritizeTests(changed, tests);
  const seen = new Set(ranked.map((r) => r.name));
  const rest = tests.filter((t) => !seen.has(t)).map((name) => ({ name, risk: 0 }));
  return ranked.concat(rest);
}
function main(argv) {
  const run = argv.includes('--run');
  const files = argv.filter((a) => a !== '--run');
  const changed = files.length ? files : changedFromGit();
  const ordered = plan(changed);
  console.log('[p7-prioritize] изменено: ' + (changed.join(', ') || 'ничего (git чист)'));
  for (const r of ordered) console.log('  риск ' + String(r.risk).padStart(3) + '  ' + r.name);
  if (run) {
    const args = ordered.map((r) => path.join('tools', r.name + '.test.cjs'));
    const res = spawnSync(process.execPath, ['--test', ...args], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
    });
    process.exit(res.status || 0);
  }
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { plan, allTests };
