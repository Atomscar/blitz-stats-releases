'use strict';
/* П23IR234 (QC 19:44): сторож пары проверок запущенного приложения
 * видел только токены кодов: перевёрнутое сравнение пути, таймаут
 * 400 секунд и чужое имя процесса проходили зелёным. Сторож: тела
 * установщика и деинсталлятора равны после нормализации имён, в
 * каждом поименно имя процесса, равенство пути с папкой установки
 * и таймаут 4 секунды обеих внешних проверок. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function body(text, name) {
  const start = text.indexOf('Function ' + name + '\n');
  assert.ok(start >= 0, 'функция проверки не найдена поименно: ' + name);
  const end = text.indexOf('\nFunctionEnd', start);
  assert.ok(end > start, 'тело функции не закрыто поименно: ' + name);
  return text.slice(start, end);
}

function normalize(text) {
  return text
    .replaceAll('un.CheckAppRunning', 'CheckAppRunning')
    .replaceAll('fv_un_check_', 'fv_check_');
}

function check(text, label) {
  const install = body(text, 'CheckAppRunning');
  const uninstall = body(text, 'un.CheckAppRunning');
  assert.equal(
    normalize(uninstall),
    normalize(install),
    label + ': тела проверок запущенного приложения разошлись поименно',
  );
  for (const [name, fn] of [
    ['CheckAppRunning', install],
    ['un.CheckAppRunning', uninstall],
  ]) {
    assert.ok(
      fn.includes('BLITZ_EXE_PATH", w "$INSTDIR\\Blitz Stats.exe"'),
      label + ': путь exe не из папки установки поименно: ' + name,
    );
    assert.ok(
      fn.includes("Get-Process -Name $\\'Blitz Stats$\\'"),
      label + ': имя проверяемого процесса не Blitz Stats поименно: ' + name,
    );
    assert.ok(
      fn.includes('$$_.Path -eq $$env:BLITZ_EXE_PATH'),
      label + ': сравнение пути не равенство с папкой установки поименно: ' + name,
    );
    assert.ok(
      !fn.includes('-ne $$env:BLITZ_EXE_PATH'),
      label + ': сравнение пути перевёрнуто поименно: ' + name,
    );
    assert.equal(
      (fn.match(/Wait-Job \$\$j -Timeout 4\)/g) || []).length,
      2,
      label + ': таймаут внешних проверок не 4 секунды поименно: ' + name,
    );
    assert.ok(
      fn.includes('IMAGENAME eq Blitz Stats.exe'),
      label + ': запасная проверка не по образу Blitz Stats.exe поименно: ' + name,
    );
  }
}

test('П23IR234: пара проверок запущенного приложения — смысл, не токены', () => {
  const roots = [path.join(__dirname, '..', '..')];
  const mirror = path.join(
    __dirname,
    '..',
    '..',
    '..',
    'blitz-stats-release-2.2.4',
    'releases-repo',
  );
  const exe = path.join(__dirname, '..', '..', '..', 'blitz-stats-exe-v2');
  for (const r of [mirror, exe]) if (fs.existsSync(path.join(r, 'installer.nsi'))) roots.push(r);
  for (const root of [...new Set(roots)])
    check(fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8'), root);
  const text = fs.readFileSync(path.join(roots[0], 'installer.nsi'), 'utf8');
  // Seeded: три мутации QC 19:44 краснеют поименно.
  assert.throws(
    () =>
      check(
        text.replaceAll('$$_.Path -eq $$env:BLITZ_EXE_PATH', '$$_.Path -ne $$env:BLITZ_EXE_PATH'),
        'seeded',
      ),
    /сравнение пути/,
  );
  assert.throws(
    () => check(text.replaceAll('-Timeout 4)', '-Timeout 400)'), 'seeded'),
    /таймаут внешних проверок/,
  );
  assert.throws(
    () =>
      check(
        text.replaceAll("Get-Process -Name $\\'Blitz Stats$\\'", "Get-Process -Name $\\'Other$\\'"),
        'seeded',
      ),
    /имя проверяемого процесса/,
  );
});
