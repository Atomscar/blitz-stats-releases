// p7-prioritize.cjs — п.89 (2.3.0): приоритизация тестов по диффу.
// Изменённый модуль -> его тесты первыми по риску, остальные следом.
// Запуск: node tools/p7-prioritize.cjs [файл ...]
// Без аргументов берёт `git diff --name-only HEAD` (если git есть).
// Печатает порядок запуска; --run сразу запускает в этом порядке.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MODULE_TESTS = [
  [/^main\.js$/, ['buyer-audit229', 'ratchet', 'integrity'], 100],
  [/^(server-license-v2|hwid-license|trial-)/, ['license-sim', 'p7-license-time'], 95],
  [/^net-fetch\.js$/, ['net-fetch', 'p7-chaos'], 90],
  [/^replay-parser\.js$/, ['p7-property', 'replay-analytics229'], 90],
  [/^(trend|analytics229)\.js$/, ['trend', 'analytics229', 'p7-property'], 80],
  [/^stability\.js$/, ['stability', 'p7-property'], 80],
  [/^settings-validate\.js$/, ['settings-validate', 'p7-fuzz'], 70],
  [/^diagnostics\.js$/, ['diagnostics', 'p7-journal-invariants'], 70],
  [/^renderer\//, ['buyer-audit229', 'widget-layout'], 60],
  [/^tools\//, ['p7-release'], 50],
];
function prioritizeTests(changedFiles, allTests) {
  const score = new Map();
  for (const file of changedFiles || []) {
    const base = String(file)
      .replace(/\\/g, '/')
      .replace(/^src\//, '');
    let matched = false;
    for (const [re, tests, risk] of MODULE_TESTS) {
      if (re.test(base)) {
        matched = true;
        for (const t of tests) score.set(t, Math.max(score.get(t) || 0, risk));
      }
    }
    // Изменённый тест запускается первым среди равных.
    const m = base.match(/tools\/(.+)\.test\.cjs$/);
    if (m) score.set(m[1], Math.max(score.get(m[1]) || 0, 85));
    if (!matched && /\.js$/.test(base)) {
      for (const t of allTests || []) score.set(t, Math.max(score.get(t) || 0, 10));
    }
  }
  return [...score.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .map(([name, risk]) => ({ name, risk }));
}

function allTests() {
  return fs
    .readdirSync(__dirname)
    .filter((n) => n.endsWith('.test.cjs'))
    .map((n) => n.replace(/\.test\.cjs$/, ''))
    .sort();
}
function changedFromGit() {
  const root = path.join(__dirname, '..');
  const r = spawnSync('git', ['diff', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный git diff, argv литералами, без shell
  if (r.status !== 0) return [];
  return r.stdout
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
function plan(changed) {
  const tests = allTests();
  const ranked = prioritizeTests(changed, tests);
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
    // biome-ignore format: nosemgrep обязан быть на строке вызова semgrep
    const res = spawnSync(process.execPath, ['--test', ...args], { // nosemgrep: blitz-no-shell-open-unchecked -- текущий Node, только тесты проекта из allTests(), без shell
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
    });
    // BX13: spawn fail / сигнал (status null) — провал, не exit 0.
    if (res.error) console.error('[p7-prioritize] spawn failed: ' + res.error.message);
    process.exit(res.status == null ? 1 : res.status);
  }
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { plan, allTests, prioritizeTests };
