// Чистота lockfile + npm audit (п.58). Свой lockfile-lint: пакет
// lockfile-lint требует node>=24 и тянет зависимость ради трёх проверок
// (хост/https/integrity), которые делает section-a4.lockfileCheck.
//
// Ф39-B (Lockfile audit #81, класс false-green):
// - все lockfile репозитория поименно, включая tools/ci-tools (раньше
//   441 пакет CI-инструментов аудитом не покрывался вообще);
// - maxBuffer: audit JSON большого дерева (src, 611 пакетов) превышает
//   дефолтный 1 МиБ execFileSync — обрезанный stdout не парсился и
//   critical маскировался под «audit недоступен — не гейт»;
// - LOCKFILE_AUDIT_STRICT=1 (ставит CI): недоступный audit — красный
//   гейт, а не молчаливый пропуск. Локально без флага прежнее поведение
//   (реестр может быть закрыт), но пропуск печатается явно.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const A4 = require('../src/section-a4.js');
const roots = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['.', 'src', 'shared', 'tools/ci-tools'];
const strict = process.env.LOCKFILE_AUDIT_STRICT === '1';
let failed = false;

// npm audit выходит с кодом != 0 при находках: JSON ищем и в stdout
// успешного прогона, и в stdout упавшего. Нет metadata — audit реально
// недоступен (endpoint/синхронизация lockfile), а не «находок нет».
function auditVulns(root) {
  let out;
  try {
    out = execFileSync('npm', ['audit', '--json', '--package-lock-only'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    out = String(e.stdout || '');
    if (!out) throw e;
  }
  const audit = JSON.parse(out);
  if (audit.error || !audit.metadata) throw new Error('audit endpoint error');
  return audit.metadata.vulnerabilities || {};
}

for (const root of roots) {
  const lockPath = path.join(root, 'package-lock.json');
  if (!fs.existsSync(lockPath)) {
    // Явно названный корень без lockfile — ошибка вызова, не пропуск:
    // опечатка в workflow иначе молча снимала бы дерево с аудита.
    console.log(root + ': нет package-lock.json — ПРОВАЛ');
    failed = true;
    continue;
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const r = A4.lockfileCheck(lock);
  console.log(root + ': пакетов ' + r.packages + ', проблем ' + r.problems.length);
  for (const p of r.problems) console.log('  ' + p);
  if (!r.ok) failed = true;
  try {
    const v = auditVulns(root);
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
    console.log(
      root +
        ': npm audit недоступен (' +
        e.message +
        ')' +
        (strict ? ' — ПРОВАЛ (LOCKFILE_AUDIT_STRICT=1)' : ' — не гейт локально'),
    );
    if (strict) failed = true;
  }
}
process.exit(failed ? 1 : 0);
