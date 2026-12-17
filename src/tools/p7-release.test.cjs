// p7-release.test.cjs — п.89+91+94+100+101 (2.3.0), BX3: логика
// релизных CLI тестируется в самих CLI-модулях (p7-prioritize,
// p7-coverage, p7-go-no-go, p7-asar-scan), а не в helper-копиях p7-lib.
// Крайние аккаунты — генератор фикстур (данные), инварианты — прямые.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Prioritize = require('./p7-prioritize.cjs');
const Coverage = require('./p7-coverage.cjs');
const GoNoGo = require('./p7-go-no-go.cjs');
const AsarScan = require('./p7-asar-scan.cjs');
const Fixtures = require('./p7-fixtures.cjs');

test('89: изменённый модуль ставит свои тесты первыми по риску', () => {
  const ranked = Prioritize.prioritizeTests(['net-fetch.js', 'trial-state-machine.js'], ['a', 'b']);
  assert.equal(ranked[0].risk, 95);
  assert.ok(ranked.some((r) => r.name === 'p7-chaos'));
  assert.ok(ranked.some((r) => r.name === 'p7-license-time'));
  const plan = Prioritize.plan(['replay-parser.js']);
  assert.equal(plan[0].name, 'p7-property');
  assert.equal(plan.length, Prioritize.allTests().length, 'план покрывает все тесты');
});

test('91: пороги покрытия — провал и отсутствие данных честно красные', () => {
  const v = Coverage.coverageVerdict({ 'trend.js': 50 }, { 'trend.js': 35, 'stability.js': 35 });
  assert.equal(v.ok, false, 'нет данных по stability — не зелёно');
  assert.equal(Coverage.coverageVerdict({ 'trend.js': 50 }, { 'trend.js': 35 }).ok, true);
  assert.equal(
    Coverage.coverageVerdict({ 'trend.js': 50 }, { 'trend.js': -5 }).ok,
    false,
    'битый порог не проходит',
  );
  const parsed = Coverage.parseCoverage('ℹ trend.js | 43.25 | 70.00 | 50.00 | 57-67');
  assert.equal(parsed['trend.js'], 43.25);
});

test('94: крайние аккаунты — размеры и инварианты', () => {
  const zero = Fixtures.extremeAccount('zero', 1);
  assert.equal(zero.statistics.all.battles, 0);
  const all = Fixtures.extremeAccount('all-tanks-724', 1);
  assert.equal(all.tanks.length, 724);
  const vet = Fixtures.extremeAccount('veteran-40k', 1);
  assert.ok(vet.statistics.all.battles > 20000, 'ветеран: ' + vet.statistics.all.battles);
  for (const kind of Fixtures.EXTREME_KINDS) {
    const a = Fixtures.extremeAccount(kind, 3).statistics.all;
    assert.ok(a.wins <= a.battles && a.battles >= 0 && a.damage_dealt >= 0, kind);
  }
  assert.deepEqual(
    Fixtures.extremeAccount('veteran-40k', 7),
    Fixtures.extremeAccount('veteran-40k', 7),
  );
});

test('100: скан артефакта ловит секрет и запрещённый файл, чистый проходит', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p7-asar-'));
  try {
    fs.writeFileSync(path.join(dir, 'main.js'), 'const x = 1;\n');
    assert.deepEqual(AsarScan.scanDir(dir, dir), []);
    fs.writeFileSync(path.join(dir, 'leak.js'), 'const k = "ghp_' + 'A'.repeat(36) + '";\n');
    fs.writeFileSync(path.join(dir, '.env'), 'SECRET=1\n');
    const hits = AsarScan.scanDir(dir, dir);
    assert.ok(hits.some((h) => h.kind === 'github-token'));
    assert.ok(hits.some((h) => h.kind === 'forbidden-file'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('101/BX15: go/no-go — FAIL и SKIP обязательного дают NO-GO', () => {
  assert.equal(GoNoGo.goNoGo([{ name: 'unit', status: 'OK' }]).verdict, 'GO');
  assert.equal(GoNoGo.goNoGo([{ name: 'unit', status: 'FAIL' }]).verdict, 'NO-GO');
  assert.equal(GoNoGo.goNoGo([{ name: 'smoke', status: 'SKIP' }]).verdict, 'NO-GO');
  const partial = GoNoGo.goNoGo([
    { name: 'unit', status: 'OK' },
    { name: 'все unit + покрытие (--full)', status: 'SKIP', required: true },
  ]);
  assert.equal(partial.verdict, 'NO-GO', 'без --full GO не выдаётся');
  assert.deepEqual(partial.skippedRequired, ['все unit + покрытие (--full)']);
});
