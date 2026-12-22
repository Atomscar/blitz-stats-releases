// gen-package.test.cjs — С5 (2.2.9): генератор пакета создаёт модуль,
// тест и запись в build.files одной командой и ничего не перезаписывает.
// Работает во временном каталоге, реальное дерево не трогает.
// Запуск: node --test tools/gen-package.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPackage, insertIntoBuildFiles } = require('./gen-package.cjs');

function tmpApp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-package-'));
  fs.mkdirSync(path.join(root, 'tools'));
  const pkg = {
    name: 'fixture',
    version: '0.0.0',
    build: { files: ['main.js', 'preload.js'] },
  };
  // Формат как в настоящем package.json: по записи на строку.
  const text =
    '{\n  "name": "fixture",\n  "version": "0.0.0",\n  "build": {\n' +
    '    "files": [\n      "main.js",\n      "preload.js"\n    ]\n  }\n}\n';
  assert.deepEqual(JSON.parse(text), pkg);
  fs.writeFileSync(path.join(root, 'package.json'), text);
  return root;
}

test('С5: генератор создаёт модуль + тест + запись в build.files', () => {
  const root = tmpApp();
  const res = createPackage(root, 'session-export');
  assert.equal(res.buildFilesUpdated, true);
  assert.ok(fs.existsSync(path.join(root, 'session-export.js')));
  assert.ok(fs.existsSync(path.join(root, 'tools', 'session-export.test.cjs')));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.files, ['main.js', 'session-export.js', 'preload.js']);
  assert.equal(pkg.version, '0.0.0', 'версию генератор не трогает');
});

test('С5: повторная генерация и плохое имя — отказ без перезаписи', () => {
  const root = tmpApp();
  createPackage(root, 'session-export');
  const before = fs.readFileSync(path.join(root, 'session-export.js'), 'utf8');
  assert.throws(() => createPackage(root, 'session-export'), /уже существует/);
  assert.equal(fs.readFileSync(path.join(root, 'session-export.js'), 'utf8'), before);
  assert.throws(() => createPackage(root, 'Bad Name'), /kebab-case/);
  assert.throws(() => createPackage(root, '../evil'), /kebab-case/);
  // QC 22 Dec 2026 16:29 CET sweep: COM0/LPT0 достижимы через
  // NAME_RE и зарезервированы Windows; надстрочные COM\u00b9 и
  // CONIN$/CLOCK$ NAME_RE не пропускает вовсе.
  for (const dev of ['con', 'prn', 'aux', 'nul', 'com0', 'com9', 'lpt0', 'lpt9']) {
    assert.throws(() => createPackage(root, dev), /зарезервировано/, dev);
  }
  assert.throws(() => createPackage(root, 'com\u00b9'), /kebab-case/);
});

test('П29PP29-PP01: зеркало ASAR_ORDERING startup230 равно asar-ordering.txt поименно и по порядку', () => {
  const root = path.join(__dirname, '..');
  const ordering = fs
    .readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  const block = startup.slice(startup.indexOf('const ASAR_ORDERING'));
  const mirror = [...block.slice(0, block.indexOf(']);')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(mirror, ordering);
});

test('С5: запись, уже стоящая в build.files, не дублируется', () => {
  const text = '{\n  "build": {\n    "files": [\n      "main.js",\n      "x.js"\n    ]\n  }\n}\n';
  assert.equal(insertIntoBuildFiles(text, 'x.js'), null);
});
