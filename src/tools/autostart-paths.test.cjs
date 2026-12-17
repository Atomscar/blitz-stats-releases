// autostart-paths.test.cjs — 2.3.0, распил порция 4: чистая часть
// автозапуска (пути Windows, 8.3-алиасы, safe-хелперы) вынесена из
// autostart.js (751->544) в autostart-paths.js ради ratchet ≤600.
// Известные значения, реэкспорт API autostart и регистрация модуля
// в упаковке.
// Запуск: node --test tools/autostart-paths.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const P = require('../autostart-paths.js');
const A = require('../autostart.js');

test('распил: normalizeWinPath — известные значения и невозможное', () => {
  assert.equal(
    P.normalizeWinPath('C:/Program Files/./Blitz Stats/../Blitz Stats/Blitz Stats.exe'),
    'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
  );
  assert.equal(
    P.normalizeWinPath('\\\\?\\C:\\Games\\blitz-stats.exe'),
    'C:\\Games\\blitz-stats.exe',
  );
  assert.equal(P.normalizeWinPath('\\\\server\\share\\app.exe'), '\\\\server\\share\\app.exe');
  // Укоренённость — часть пути: drive-relative/root-relative/relative различны.
  assert.equal(P.normalizeWinPath('C:foo\\bar.exe'), 'C:foo\\bar.exe');
  assert.equal(P.normalizeWinPath('\\foo\\bar.exe'), '\\foo\\bar.exe');
  assert.equal(P.normalizeWinPath('foo\\bar.exe'), 'foo\\bar.exe');
  assert.equal(P.normalizeWinPath('C:\\Games. \\app.exe.'), 'C:\\Games\\app.exe');
  assert.equal(P.normalizeWinPath(''), null);
  assert.equal(P.normalizeWinPath(42), null);
});

test('распил: samePath/componentEquals — 8.3 только известные алиасы', () => {
  assert.equal(
    P.samePath(
      'C:\\PROGRA~1\\Blitz Stats\\BLITZS~1.EXE',
      'c:/program files/blitz stats/blitz stats.exe',
    ),
    true,
  );
  assert.equal(P.samePath('C:\\Games\\app.exe', 'D:\\Games\\app.exe'), false);
  assert.equal(P.componentEquals('progra~1', 'program files'), true);
  // BLITZS~1 не равен одновременно «Blitz Stats» и «Blitz Store».
  assert.equal(P.componentEquals('blitzs~1', 'blitz store'), false);
  assert.equal(P.KNOWN_83['blitzs~1.exe'], 'blitz stats.exe');
  assert.equal(P.baseName('C:\\Games\\Blitz Stats.EXE'), 'blitz stats.exe');
  assert.equal(P.baseName(null), '');
});

test('распил: cleanExePath — только абсолютный локальный .exe', () => {
  assert.equal(P.cleanExePath('C:\\Games\\Blitz Stats.exe'), 'C:\\Games\\Blitz Stats.exe');
  assert.equal(P.cleanExePath('"C:\\Games\\blitz-stats.exe"'), 'C:\\Games\\blitz-stats.exe');
  assert.equal(P.cleanExePath('\\\\server\\share\\Blitz Stats.exe'), null); // UNC
  assert.equal(P.cleanExePath('C:Games\\Blitz Stats.exe'), null); // drive-relative
  assert.equal(P.cleanExePath('C:\\Games\\%TEMP%\\app.exe'), null); // %VAR%
  assert.equal(P.cleanExePath('C:\\Games\\CON.exe'), null); // зарезервированное имя
  assert.equal(P.cleanExePath('C:\\Games\\app.dll'), null);
});

test('распил: safeGet/boolish/isExplicitOff — известные значения', () => {
  assert.equal(P.safeGet({ a: 1 }, 'a'), 1);
  assert.equal(P.safeGet(null, 'a'), undefined);
  const boom = Object.defineProperty({}, 'x', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(P.safeGet(boom, 'x'), undefined); // бросающий геттер — отсутствующее
  assert.deepEqual(
    [P.boolish('on'), P.boolish('off'), P.boolish('2026'), P.boolish(1), P.boolish(null)],
    [true, false, null, true, null],
  );
  assert.deepEqual(
    [
      P.isExplicitOff('off'),
      P.isExplicitOff(1700000000000),
      P.isExplicitOff('2026'),
      P.isExplicitOff('2026-12-13T10:00:00'),
      P.isExplicitOff(0),
    ],
    [true, true, false, true, false],
  );
  assert.deepEqual(P.EXPECTED_EXE_BASENAMES, ['blitz stats.exe', 'blitz-stats.exe']);
});

test('распил: API autostart прежний, реэкспорт — те же функции', () => {
  assert.equal(A.cleanExePath, P.cleanExePath);
  assert.equal(A.normalizeWinPath, P.normalizeWinPath);
  assert.equal(A.samePath, P.samePath);
  assert.equal(A.EXPECTED_EXE_BASENAMES, P.EXPECTED_EXE_BASENAMES);
  assert.deepEqual(Object.keys(A).sort(), [
    'AUTOSTART_ARGS',
    'EXPECTED_EXE_BASENAMES',
    'RUN_VALUE_NAMES',
    'argsForWrite',
    'cleanExePath',
    'cleanupEntryArgs', // фаза31: экспорт используется продуктом, список ключей обновлён
    'effectiveState',
    'isTempUnpackPath',
    'normalizeWinPath',
    'ourLaunchItems',
    'planReconcile',
    'portableHint',
    'quoteRunValue',
    'resolveExePath',
    'samePath',
    'verifyAutostart',
  ]);
  assert.deepEqual(A.AUTOSTART_ARGS, ['--hidden']);
  assert.equal(
    A.quoteRunValue('C:\\Program Files\\Blitz Stats\\Blitz Stats.exe', [
      '--hidden',
      '--proxy-server=x',
    ]),
    '"C:\\Program Files\\Blitz Stats\\Blitz Stats.exe" --hidden',
  );
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('autostart.js') <= capFor('autostart.js', 600),
    'autostart ' + lines('autostart.js'),
  );
  assert.ok(
    lines('autostart-paths.js') <= capFor('autostart-paths.js', 600),
    'autostart-paths ' + lines('autostart-paths.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('autostart-paths.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('autostart-paths.js'), 'нет в asar-ordering');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'autostart-paths.js'"), 'нет в ASAR_ORDERING startup230');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['autostart.js'] === undefined ||
      baseline.grandfathered['autostart.js'] > 600,
    'grandfathered только для >600: autostart.js',
  ); // фаза32
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['autostart-paths.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});
