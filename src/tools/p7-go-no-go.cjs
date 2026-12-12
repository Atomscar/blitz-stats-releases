// p7-go-no-go.cjs — п.101 (2.3.0): автоматический go/no-go.
// Один релизный отчёт-гейт собирает шаги и выносит вердикт; канал
// переключается по-прежнему вручную, скрипт ничего не публикует.
// Запуск: node tools/p7-go-no-go.cjs [--full]
//   по умолчанию быстрые шаги: pack-completeness, asar-scan, p7-тесты;
//   --full добавляет все unit (tools/*.test.cjs) и покрытие (п.91).
// SKIP обязательного шага = NO-GO: «не проверено» не равно «зелёно».
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Lib = require('./p7-lib.cjs');

const ROOT = path.join(__dirname, '..');
function runStep(name, args, required) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  const ms = Date.now() - t0;
  const status = r.status === 0 ? 'OK' : 'FAIL';
  console.log(
    '[go/no-go] ' + status.padEnd(4) + ' ' + name + ' (' + (ms / 1000).toFixed(1) + ' c)',
  );
  if (status === 'FAIL') {
    console.log(((r.stdout || '') + (r.stderr || '')).slice(-3000));
  }
  return { name, status, required: required !== false, ms };
}
function main(argv) {
  const full = argv.includes('--full');
  const steps = [];
  steps.push(runStep('pack-completeness', ['tools/pack-completeness.js']));
  steps.push(runStep('asar-scan (п.100)', ['tools/p7-asar-scan.cjs']));
  const p7tests = fs
    .readdirSync(__dirname)
    .filter((n) => n.startsWith('p7-') && n.endsWith('.test.cjs'))
    .sort()
    .map((n) => path.join('tools', n));
  steps.push(runStep('p7-тесты (' + p7tests.length + ')', ['--test', ...p7tests]));
  if (full) {
    const all = fs
      .readdirSync(__dirname)
      .filter((n) => n.endsWith('.test.cjs'))
      .sort()
      .map((n) => path.join('tools', n));
    steps.push(runStep('все unit (' + all.length + ')', ['--test', ...all]));
    steps.push(runStep('покрытие пороги (п.91)', ['tools/p7-coverage.cjs']));
  } else {
    steps.push({ name: 'все unit + покрытие (--full)', status: 'SKIP', required: false, ms: 0 });
    console.log('[go/no-go] SKIP все unit + покрытие: быстрый режим, нужен --full перед каналом');
  }
  const v = Lib.goNoGo(steps);
  console.log(
    '[go/no-go] ВЕРДИКТ: ' +
      v.verdict +
      (v.failed.length ? '; упало: ' + v.failed.join(', ') : '') +
      (v.skippedRequired.length ? '; не проверено: ' + v.skippedRequired.join(', ') : '') +
      (v.skippedOptional.length
        ? '; пропущено необязательное: ' + v.skippedOptional.join(', ')
        : ''),
  );
  process.exit(v.verdict === 'GO' ? 0 : 1);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { main };
