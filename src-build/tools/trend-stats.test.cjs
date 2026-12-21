// trend-stats.test.cjs — 2.3.0, распил порция 2: чистая статистика
// тренда вынесена из trend.js (700->582) в trend-stats.js ради
// ratchet ≤600. Известные значения, реэкспорт API trend и
// регистрация модуля в упаковке.
// Запуск: node --test tools/trend-stats.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const S = require('../trend-stats.js');
const Trend = require('../trend.js');

test('распил: aggregate — известные значения, неизвестный урон не ноль', () => {
  assert.deepEqual(
    S.aggregate([
      { battles: 10, wins: 6, damage: 18000 },
      { battles: 30, wins: 15, damage: 54000 },
    ]),
    { battles: 40, wins: 21, damage: 72000, winrate: 52.5, avgDamage: 1800 },
  );
  assert.deepEqual(
    S.aggregate([
      { battles: 10, wins: 6, damage: 18000 },
      { battles: 10, wins: 4, damage: null },
    ]),
    { battles: 20, wins: 10, damage: null, winrate: 50, avgDamage: null },
  );
  assert.deepEqual(S.aggregate([]), {
    battles: 0,
    wins: 0,
    damage: null,
    winrate: null,
    avgDamage: null,
  });
});

test('распил: wilson/newcombe — контрольные значения и невозможное', () => {
  assert.deepEqual(S.wilsonInterval(50, 100), {
    p: 0.5,
    low: 0.4038315303659956,
    high: 0.5961684696340044,
  });
  assert.deepEqual(S.wilsonInterval(0, 10), { p: 0, low: 0, high: 0.2775327998628892 });
  // П27HI-ZB10: границы без округления (округление съедало значимость).
  assert.deepEqual(S.newcombeWilsonPp(0, 10, 5, 10), {
    lowPp: 11.736746745022215,
    highPp: 76.3406909487436,
  });
  assert.deepEqual(S.newcombeWilsonPp(100, 200, 120, 200), {
    lowPp: 0.2558269512670894,
    highPp: 19.480366481527277,
  });
  assert.deepEqual(S.newcombeWilsonPp(50, 100, 50, 100), {
    lowPp: -13.600275402907416,
    highPp: 13.600275402907416,
  });
  assert.equal(S.newcombeWilsonPp(11, 10, 5, 10), null);
  assert.equal(S.newcombeWilsonPp(0, 0, 5, 10), null);
  assert.equal(S.newcombeWilsonPp('5', 10, 5, 10), null);
});

test('распил: classifyDelta — стрелки, стабильность, мусор', () => {
  assert.deepEqual(S.classifyDelta(10, { lowPp: 2, highPp: 18 }), {
    arrow: '▲',
    label: 'форма растёт',
    significant: true,
  });
  assert.deepEqual(S.classifyDelta(-10, { lowPp: -18, highPp: -2 }), {
    arrow: '▼',
    label: 'спад формы',
    significant: true,
  });
  assert.equal(S.classifyDelta(0, { lowPp: -5, highPp: 5 }).label, 'форма стабильна');
  assert.equal(S.classifyDelta(0, { lowPp: -5, highPp: 5.0001 }).label, 'мало данных для вывода');
  assert.equal(S.classifyDelta(1, { lowPp: 0, highPp: 2 }).significant, false);
  assert.equal(S.classifyDelta(NaN, { lowPp: 1, highPp: 2 }).label, 'мало данных для вывода');
  const evil = {
    get lowPp() {
      throw new Error('x');
    },
    highPp: 9,
  };
  assert.equal(S.classifyDelta(5, evil).label, 'мало данных для вывода');
});

test('распил: insufficient и safeGet — известные значения', () => {
  assert.deepEqual(S.insufficient('snapshots', 5, 20, 7, 'учтено 5 боёв'), {
    status: 'insufficient',
    source: 'snapshots',
    battles: 5,
    minBattles: 20,
    windowDays: 7,
    message:
      'Недостаточно данных: учтено 5 боёв (нужно минимум 20 боёв за 7 дней с ежедневными снимками)',
  });
  assert.equal(S.safeGet({ x: 7 }, 'x'), 7);
  assert.equal(S.safeGet(null, 'x'), undefined);
  assert.equal(
    S.safeGet(
      {
        get x() {
          throw new Error('x');
        },
      },
      'x',
    ),
    undefined,
  );
});

test('распил: API trend прежний, реэкспорт — те же функции', () => {
  assert.equal(Trend.newcombeWilsonPp, S.newcombeWilsonPp);
  assert.equal(Trend.classifyDelta, S.classifyDelta);
  assert.deepEqual(Object.keys(Trend).sort(), [
    'MIN_BATTLES',
    'WINDOW_DAYS',
    'bayesShrinkRate',
    'bhFdr',
    'classifyDelta',
    'computeTrend',
    'conformalInterval',
    'cusumWinShift',
    'glicko2',
    'hexbinCounts',
    'jsonRepairLite',
    'kaplanMeier',
    'madAnomalies',
    'mannKendallTheilSen',
    'newcombeWilsonPp',
    'radarPercentiles',
    'snapshotDeltas',
    'spreadsheetXml',
    'sprtTilt',
    'trendDisplay', // QC232-DELTA: единая формула дельты для санитизации
  ]);
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(lines('trend.js') <= capFor('trend.js', 600), 'trend ' + lines('trend.js'));
  assert.ok(
    lines('trend-stats.js') <= capFor('trend-stats.js', 600),
    'trend-stats ' + lines('trend-stats.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('trend-stats.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('trend-stats.js'), 'нет в asar-ordering');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['trend.js'] === undefined || baseline.grandfathered['trend.js'] > 600,
    'grandfathered только для >600: trend.js',
  ); // фаза32
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['trend-stats.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});
