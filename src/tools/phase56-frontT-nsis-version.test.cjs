'use strict';
/* Фаза 56 фронт T: release-build #12 упал на Windows makensis 3.11 —
 * installer.nsi:70, временный файл разбора VERSION не удалялся после
 * файлового чтения. Ремонт классом: разбор VERSION строковым
 * !searchparse без временного файла в installer.nsi и portable.nsi.
 * Этот тест — seeded-структура: старый файловый паттерн обязан
 * ловиться, все проверки VERSION обязаны остаться поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const FILES = ['installer.nsi', 'portable.nsi'];
const V = (n) => '$' + '{' + n + '}'; // NSIS-подстановка, не JS-шаблон
const STRING_PARSES = [
  '!searchparse "v=' +
    V('VERSION') +
    ';" "v=" VERSION_MAJOR "." VERSION_MINOR "." VERSION_PATCHREST ";"',
  '!searchparse "v=' + V('VERSION_PATCHREST') + ';" "v=" VERSION_PATCH "-" VERSION_PRE_PARSED ";"',
  '!searchparse "v=' + V('VERSION_PRE') + ';" "v=" VERSION_PRE_NAME "." VERSION_PRE_NUM ";"',
];
const VERSION_ERRORS = [
  'VERSION is required',
  'VERSION=0.0.0-dev is a dev build',
  'VERSION must not contain path characters',
  'VERSION must not contain $ or spaces',
  'VERSION must be x.y.z or x.y.z-beta.N',
  'VERSION component must be digits only',
  'VERSION component has leading zero',
  'VERSION component >65535',
  'VERSION prerelease must be alpha.N, beta.N or rc.N',
  'VERSION prerelease number has leading zero',
  'VERSION prerelease number must be digits',
  'VERSION prerelease number >65535',
];

function checkNsi(name, text) {
  assert.ok(!text.includes('.blitz-version-'), `${name}: временный файл VERSION вернулся`);
  assert.ok(!/^\s*!delfile/m.test(text), `${name}: !delfile вернулся`);
  assert.ok(!/^\s*!appendfile/m.test(text), `${name}: !appendfile вернулся`);
  assert.ok(!/!searchparse\s+\/file/.test(text), `${name}: файловый !searchparse вернулся`);
  for (const line of STRING_PARSES) {
    assert.equal(text.split(line).length - 1, 1, `${name}: нет ровно одного: ${line}`);
  }
  for (const err of VERSION_ERRORS) {
    assert.ok(text.includes(err), `${name}: потеряна проверка VERSION: ${err}`);
  }
}

for (const name of FILES) {
  test(`фронт T: ${name} разбирает VERSION строкой, без временного файла`, () => {
    const raw = fs.readFileSync(path.join(ROOT, name));
    assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${name}: потерян UTF-8 BOM`);
    checkNsi(name, raw.toString('utf8'));
  });

  test(`фронт T seeded: ${name} со старым файловым паттерном ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const seeded = text.replace(
      STRING_PARSES[0],
      [
        '!appendfile "' +
          V('__FILEDIR__') +
          '/.blitz-version-seeded.tmp" "v=' +
          V('VERSION') +
          ';"',
        '!searchparse /file "' +
          V('__FILEDIR__') +
          '/.blitz-version-seeded.tmp" "v=" VERSION_MAJOR "." VERSION_MINOR "." VERSION_PATCHREST ";"',
        '!delfile "' + V('__FILEDIR__') + '/.blitz-version-seeded.tmp"',
      ].join('\n  '),
    );
    assert.notEqual(seeded, text, 'seeded-подмена не применилась');
    assert.throws(() => checkNsi(name, seeded), /временный файл VERSION вернулся/);
  });

  test(`фронт T seeded: ${name} без проверки VERSION ловится`, () => {
    const text = fs.readFileSync(path.join(ROOT, name), 'utf8');
    const seeded = text.replaceAll('VERSION component >65535', 'VERSION component ok');
    assert.notEqual(seeded, text, 'seeded-подмена не применилась');
    assert.throws(() => checkNsi(name, seeded), /потеряна проверка VERSION/);
  });
}

test('фронт T: пути дерева не перепутаны (зеркало src, desktop src-build)', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  if (fs.existsSync(path.join(ROOT, 'src-build'))) {
    assert.ok(installer.includes(V('__FILEDIR__') + '\\src-build\\assets\\icon.ico'));
    assert.ok(portable.includes(V('__FILEDIR__') + '\\src-build\\assets\\icon.ico'));
    assert.ok(!installer.includes(V('__FILEDIR__') + '\\src\\assets\\icon.ico'));
  } else {
    assert.ok(installer.includes(V('__FILEDIR__') + '\\src\\assets\\icon.ico'));
    assert.ok(portable.includes(V('__FILEDIR__') + '\\src\\assets\\icon.ico'));
    assert.ok(!installer.includes(V('__FILEDIR__') + '\\src-build\\assets\\icon.ico'));
  }
});
