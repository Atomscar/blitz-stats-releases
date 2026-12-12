// Чистота lockfile + npm audit (п.58). Свой lockfile-lint: пакет
// lockfile-lint требует node>=24 и тянет зависимость ради трёх проверок
// (хост/https/integrity), которые делает section-a4.lockfileCheck.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const A4 = require('../src/section-a4.js');
const roots = process.argv.slice(2).length ? process.argv.slice(2) : ['.', 'src', 'shared'];
let failed = false;
for (const root of roots) {
  const lockPath = path.join(root, 'package-lock.json');
  if (!fs.existsSync(lockPath)) {
    console.log(root + ': нет package-lock.json — пропуск');
    continue;
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const r = A4.lockfileCheck(lock);
  console.log(root + ': пакетов ' + r.packages + ', проблем ' + r.problems.length);
  for (const p of r.problems) console.log('  ' + p);
  if (!r.ok) failed = true;
  try {
    const out = execFileSync('npm', ['audit', '--json', '--package-lock-only'], {
      cwd: root,
      encoding: 'utf8',
    });
    const audit = JSON.parse(out);
    const v = (audit.metadata && audit.metadata.vulnerabilities) || {};
    console.log(
      root +
        ': npm audit critical=' +
        (v.critical || 0) +
        ' high=' +
        (v.high || 0) +
        ' moderate=' +
        (v.moderate || 0),
    );
    if ((v.critical || 0) > 0) failed = true;
  } catch (e) {
    // npm audit выходит с кодом != 0 при находках: парсим stdout.
    try {
      const audit = JSON.parse(String(e.stdout || '{}'));
      if (audit.error || !audit.metadata) throw new Error('audit endpoint error');
      const v = (audit.metadata && audit.metadata.vulnerabilities) || {};
      console.log(
        root +
          ': npm audit critical=' +
          (v.critical || 0) +
          ' high=' +
          (v.high || 0) +
          ' moderate=' +
          (v.moderate || 0),
      );
      if ((v.critical || 0) > 0) failed = true;
    } catch (_e2) {
      console.log(root + ': npm audit недоступен (' + e.message + ') — не гейт');
    }
  }
}
process.exit(failed ? 1 : 0);
