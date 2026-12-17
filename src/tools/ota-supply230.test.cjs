'use strict';
/* Новые дефекты OTA/supply 2.3.0 (поиск после заморозки 687/66):
 * 1) compareVersions игнорировал prerelease: beta 2.3.0-beta.1 никогда
 *    не получала стабильную 2.3.0 (ядро равно — баннер подавлялся).
 * 2) main.isPortable — слабая копия isPortableExe: префикс TEMP без
 *    разделителя (TempEvil = portable, OTA выключена), без флага.
 * 3) scrubText не скрывал serial-значения в тексте (serialNumber=…),
 *    хотя scrubObject те же имена скрывает: лог/отчёт утекал серийник.
 * 4) windows-smoke: @playwright/test@1.66.0@1.66.0 — битая npm-спека. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const MIRROR = test.mirrorRoot(ROOT); // фаза32 H: в зеркале корень — само зеркало
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');

test('compareVersions: prerelease < stable того же ядра, порядок beta', () => {
  const { compareVersions } = require(path.join(SRC, 'ota-max230.js'));
  assert.equal(typeof compareVersions, 'function');
  assert.ok(compareVersions('2.3.0', '2.3.0-beta.1') > 0, 'stable новее beta');
  assert.ok(compareVersions('2.3.0-beta.1', '2.3.0') < 0, 'beta не обновление поверх stable');
  assert.ok(compareVersions('2.3.0-beta.2', '2.3.0-beta.10') < 0, 'числовые id по числу');
  assert.ok(compareVersions('2.3.0-beta.1', '2.3.0-beta') > 0, 'длиннее при равном префиксе новее');
  assert.ok(compareVersions('2.3.0-alpha', '2.3.0-beta') < 0, 'лексикографические id');
  assert.equal(compareVersions('2.3.0+build5', '2.3.0'), 0, 'build-метаданные не версия');
  assert.ok(compareVersions('2.3.1-beta.1', '2.3.0') > 0, 'beta следующего ядра новее');
  assert.ok(compareVersions('1.0.0', '2.3.0') < 0, 'даунгрейд 1.0.0 не обновление');
  assert.equal(compareVersions('2.3.0', '2.3.0'), 0);
  // Ф31: main сравнивает строгим semver, OtaMax230 — fallback для невалидных (П29QV29-QV04).
  assert.match(
    main,
    /return va && vb \? Semver230\.compare\(va, vb\) : OtaMax230\.compareVersions\(a, b\);/,
  );
});

test('isPortable в main делегирует isPortableExe, слабой копии нет', () => {
  assert.match(main, /function isPortable\(\) \{ return isPortableExe\(\); \}/);
  assert.doesNotMatch(main, /execPath\.toLowerCase\(\)\.startsWith\(tmp\)/);
});

test('scrubText скрывает serial-значения в тексте как scrubObject', () => {
  const { scrubText } = require(path.join(SRC, 'diagnostics.js'));
  for (const name of [
    'serial',
    'serialNum',
    'serialNumber',
    'boardSerial',
    'diskSerial',
    'deviceSerial',
    'uuid',
  ]) {
    const out = scrubText(name + '=ABC123456789XYZ');
    assert.ok(!out.includes('ABC123456789XYZ'), name + ' утёк: ' + out);
  }
  // Обычный текст без серийников не трогаем.
  assert.equal(scrubText('серия побед: 5'), 'серия побед: 5');
});

test('windows-smoke: валидная спека Playwright с ignore-scripts', () => {
  const wf = fs.readFileSync(
    path.join(MIRROR, '.github', 'workflows', 'windows-smoke-test.yml'),
    'utf8',
  );
  assert.doesNotMatch(wf, /@playwright\/test@[\d.]+@/);
  assert.match(
    wf,
    /npm install --no-save --ignore-scripts --prefix tools\\win-smoke-test @playwright\/test@1\.66\.0\s*$/m,
  );
});
