// test-count-floor230.test.cjs — нижняя граница числа тестов
// (контроль качества 05:24 CET 24 Dec 2026): оба сторожа набора
// краснеют на потере части тестов, честный полный набор зелёный,
// обход границы без причины не принимается. Исполняет настоящие
// parseUnitTap и testSuiteHealth, а не их копии.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MIN_TESTS, validateBaseline, resolveMinTests } = require('./test-count-floor230.cjs');
const Gates = require('./gates.cjs');
const G = require('./process-gates230.cjs');

const tap = (n) =>
  [
    'TAP version 13',
    'ok 1 - единственный',
    '# tests ' + n,
    '# suites 0',
    '# pass ' + n,
    '# fail 0',
    '# cancelled 0',
    '# skipped 0',
    '# todo 0',
  ].join('\n');

test('граница: TAP с 1, 10 и 100 тестами красный поименно, полный набор зелёный', () => {
  assert.ok(MIN_TESTS > 100, 'граница выше проб QC: ' + MIN_TESTS);
  for (const n of [1, 10, 100, MIN_TESTS - 1]) {
    const r = Gates.parseUnitTap(tap(n));
    assert.equal(r.ok, false, 'tests=' + n);
    assert.equal(r.belowFloor, true, 'tests=' + n);
    assert.match(Gates.unitTapNote(r), /ниже нижней границы/, 'tests=' + n);
  }
  const full = Gates.parseUnitTap(tap(MIN_TESTS));
  assert.equal(full.ok, true, Gates.unitTapNote(full));
  assert.equal(full.belowFloor, false);
});

test('граница: здоровье набора с 1, 10 и 100 тестами красное, полный набор зелёный', () => {
  for (const n of [1, 10, 100, MIN_TESTS - 1]) {
    const r = G.testSuiteHealth({ total: n, failed: 0, flaky: 0, quarantine: [] });
    assert.equal(r.ok, false, 'total=' + n);
    assert.match(r.failures.join(' '), /ниже нижней границы/, 'total=' + n);
  }
  assert.equal(
    G.testSuiteHealth({ total: MIN_TESTS, failed: 0, flaky: 0, quarantine: [] }).ok,
    true,
  );
});

test('граница: обход без причины не принимается, baseline без note красный', () => {
  assert.throws(() => resolveMinTests({ minTests: 0 }), /без minTestsReason/);
  assert.throws(() => Gates.parseUnitTap(tap(1), undefined, { minTests: 0 }), /minTestsReason/);
  assert.equal(resolveMinTests({ minTests: 0, minTestsReason: 'синтетическая проба' }), 0);
  assert.equal(resolveMinTests({}), MIN_TESTS);
  assert.throws(() => validateBaseline({ minTests: 10 }), /нет note/);
  assert.throws(() => validateBaseline({ minTests: 0, note: 'x' }), /положительное целое/);
  assert.equal(validateBaseline({ minTests: 10, note: 'причина' }), 10);
});
