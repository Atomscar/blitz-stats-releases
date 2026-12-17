// analytics-core229.test.cjs — 2.3.0, распил порция 12:
// analytics229.js 871->510, общие строгие хелперы + п.66–68
// (байес/Glicko-2/CUSUM) вынесены дословно в analytics-core229.js
// (409) ради ratchet ≤600. Известные значения (golden снят до
// распила и совпал после), реэкспорт API analytics229 (===),
// регистрация в упаковке/startup/renderer/catch-baseline,
// grandfathered analytics229 убрана.
// Запуск: node --test tools/analytics-core229.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../analytics-core229.js');
const A = require('../analytics229.js');

test('п.66 байес: известные значения', () => {
  const small = C.bayesShrinkRate(3, 3);
  assert.ok(Math.abs(small.ratePct - 54.5454) < 0.001, small.ratePct);
  const big = C.bayesShrinkRate(6195, 10000);
  assert.ok(Math.abs(big.ratePct - 61.95) < 0.05, big.ratePct);
  // (50 + 0.6*10) / (100 + 10) = 56/110
  assert.ok(
    Math.abs(C.bayesShrinkRate(50, 100, { priorRate: 0.6, priorWeight: 10 }).rate - 56 / 110) <
      1e-12,
  );
  assert.equal(C.bayesShrinkRate(5, 3), null);
  assert.equal(C.bayesShrinkRate('50', 100), null);
});

test('п.67 Glicko-2: пример Glickman 1464.06 / RD 151.52 / vol 0.05999', () => {
  const r = C.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, [
    { rating: 1400, rd: 30, score: 1 },
    { rating: 1550, rd: 100, score: 0 },
    { rating: 1700, rd: 300, score: 0 },
  ]);
  assert.ok(Math.abs(r.rating - 1464.06) < 0.05, r.rating);
  assert.ok(Math.abs(r.rd - 151.52) < 0.05, r.rd);
  assert.ok(Math.abs(r.vol - 0.05999) < 0.0001, r.vol);
  const idle = C.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, []);
  assert.equal(idle.rating, 1500);
  assert.ok(idle.rd > 200, 'без игр RD растёт');
  assert.equal(C.glicko2(null, []), null);
});

test('п.68 CUSUM: известные значения, дубли и конфликт — карантин', () => {
  const up = C.cusumWinShift([1, 1, 1, 1, 1]);
  assert.deepEqual([up.alarm, up.direction, up.index], [true, 'up', 4]);
  const down = C.cusumWinShift([0, 0, 0, 0, 0]);
  assert.deepEqual([down.alarm, down.direction, down.index], [true, 'down', 4]);
  assert.equal(C.cusumWinShift([1, 0, 1, 0, 1, 0, 1, 0]).alarm, false);
  const dup = C.cusumWinShift([
    { win: 1, arenaId: 5 },
    { win: 1, arenaId: '005' },
    { win: 1, arenaId: 6 },
  ]);
  assert.deepEqual([dup.counted, dup.skipped], [2, 1]);
  const conflict = C.cusumWinShift([{ win: 1, result: 'loss' }]);
  assert.deepEqual([conflict.counted, conflict.skipped], [0, 1]);
});

test('хелперы ядра: строгие известные значения', () => {
  assert.equal(C.strictNum(5), 5);
  assert.equal(C.strictNum('5'), null);
  assert.equal(C.strictNum(true), null);
  assert.equal(C.normIdKey('001'), '1');
  assert.equal(C.normIdKey(1), '1');
  assert.equal(C.normIdKey(''), null);
  assert.equal(C.outcomeOf('draw'), 0.5);
  assert.equal(C.outcomeOf(' Victory '), 1);
  assert.equal(C.outcomeOf('мусор'), null);
  assert.equal(C.rowOutcome({ win: 1, result: 'loss' }), null);
  assert.equal(C.battleIdKey({ arenaId: '', id: 7 }), '7');
  assert.equal(C.parseDateStrict('2026-02-31'), null);
  assert.equal(C.parseDateStrict('2026-01-01'), Date.UTC(2026, 0, 1));
  const thrower = Object.defineProperty({}, 'x', {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(C.safeGetStrict(thrower, 'x'), C.GETTER_THROW);
  assert.equal(C.safeGet(thrower, 'x'), undefined);
  assert.equal(Object.isFrozen(C), true);
});

test('распил: API analytics229 прежний, реэкспорт ===, хелперы не утекают', () => {
  assert.deepEqual(Object.keys(A), [
    'bayesShrinkRate',
    'glicko2',
    'cusumWinShift',
    'bhFdr',
    'conformalInterval',
    'mannKendallTheilSen',
    'kaplanMeier',
    'sprtTilt',
    'madAnomalies',
    'radarPercentiles',
    'hexbinCounts',
    'spreadsheetXml',
    'jsonRepairLite',
  ]);
  assert.equal(A.bayesShrinkRate, C.bayesShrinkRate);
  assert.equal(A.glicko2, C.glicko2);
  assert.equal(A.cusumWinShift, C.cusumWinShift);
  for (const k of ['safeGet', 'strictNum', 'normIdKey', 'GETTER_THROW']) {
    assert.equal(k in A, false, k);
  }
  assert.equal(Object.isFrozen(A), true);
});

test('распил: регистрация в упаковке/renderer и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('analytics-core229.js'), true);
  assert.ok(
    pkg.build.files.indexOf('analytics-core229.js') < pkg.build.files.indexOf('analytics229.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('analytics-core229.js'), true);
  assert.ok(ordering.indexOf('analytics-core229.js') < ordering.indexOf('analytics229.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'analytics-core229.js'"), true);
  assert.ok(startup.indexOf("'analytics-core229.js'") < startup.indexOf("'analytics229.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(index.indexOf('../analytics-core229.js') >= 0);
  assert.ok(index.indexOf('../analytics-core229.js') < index.indexOf('../analytics229.js'));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['analytics-core229.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('analytics229.js' in ratchet.grandfathered) || ratchet.grandfathered['analytics229.js'] > 600,
    'grandfathered только для >600: analytics229.js',
  ); // фаза32: cap в baseline
  for (const f of ['analytics229.js', 'analytics-core229.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});
