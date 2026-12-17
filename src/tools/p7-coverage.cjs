// p7-coverage.cjs — п.91 (2.3.0): пирамида с честными порогами.
// Встроенное покрытие node (--experimental-test-coverage), без c8:
// прогоняет ядерные тесты, сверяет line% с tools/p7-thresholds.json.
// Запуск: node tools/p7-coverage.cjs   (exit 1 при провале порога)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function coverageVerdict(measured, thresholds) {
  const rows = [];
  // ПIC4-230: пустые пороги — «ничего не проверено», не зелёное.
  let ok = !!thresholds && Object.keys(thresholds).length > 0;
  for (const [file, min] of Object.entries(thresholds || {})) {
    const got = measured ? measured[file] : undefined;
    // BF13: отрицательный/ >100 / нечисловой порог — битая конфигурация,
    // а не «проходит всегда» (порог -5 раньше пропускал 0% покрытия).
    const minValid = Number.isFinite(min) && min >= 0 && min <= 100;
    const pass = minValid && Number.isFinite(got) && got >= 0 && got <= 100 && got >= min;
    if (!pass) ok = false;
    rows.push({ file, min, got: Number.isFinite(got) ? got : null, pass });
  }
  return { ok, rows };
}
function parseCoverage(text) {
  const out = {};
  const byBase = new Map(); // basename -> Set полных путей (не корневых)
  for (const line of String(text).split('\n')) {
    // ПIC4-230: .cjs/.mjs и Windows-пути с backslash видны парсеру,
    // ключи нормализуются к '/'.
    const m = line.match(/([\w./\\-]+\.(?:js|cjs|mjs))\s*\|\s*([\d.]+)\s*\|/);
    if (!m) continue;
    const full = m[1].replace(/\\/g, '/');
    const value = Number(m[2]);
    // Дубли одного пути — минимум: больший процент не прячет меньший.
    if (!(full in out) || value < out[full]) out[full] = value;
    const base = full.split('/').pop();
    if (base !== full) {
      if (!byBase.has(base)) byBase.set(base, new Set());
      byBase.get(base).add(full);
    }
  }
  // BF13/ПIC4-230: basename-ключ только без коллизии: a/trend.js=99 и
  // b/trend.js=10 не дают trend.js=99 (ложный pass порога); корневой
  // файл владеет своим именем сам, вложенный его не перезаписывает.
  for (const [base, paths] of byBase) {
    if (base in out) continue;
    if (paths.size === 1) out[base] = out[[...paths][0]];
  }
  return out;
}

function main() {
  const root = path.join(__dirname, '..');
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'p7-thresholds.json'), 'utf8'));
  // BF13: отсутствующий тест из конфига — падение, а не молчаливая
  // фильтрация (покрытие считалось по меньшему набору и зеленело).
  const missing = cfg.tests.filter((t) => !fs.existsSync(path.join(root, t)));
  if (missing.length) {
    console.log(
      '[p7-coverage] FAIL: тесты из p7-thresholds.json отсутствуют: ' + missing.join(', '),
    );
    process.exit(1);
  }
  const tests = cfg.tests;
  const r = spawnSync(process.execPath, ['--experimental-test-coverage', '--test', ...tests], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    // ПIC4-230: зависший тест не вешает гейт навсегда.
    timeout: 900000,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.error) {
    console.log('[p7-coverage] FAIL: spawn: ' + (r.error.code || r.error.message));
    process.exit(1);
  }
  if (r.status !== 0) {
    console.log(out.slice(-4000));
    console.log('[p7-coverage] FAIL: ядерные тесты красные, покрытие не считается');
    process.exit(1);
  }
  const verdict = coverageVerdict(parseCoverage(out), cfg.thresholds);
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
module.exports = { main, coverageVerdict, parseCoverage };
