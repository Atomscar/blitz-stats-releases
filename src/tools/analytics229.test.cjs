'use strict';
// 2.2.9 п.66–68: байес/Glicko-2/CUSUM — известные значения, не снимки.
// Запуск: node --test tools/analytics229.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../trend.js');

test('п.66 байес: 3/3 не 100%, большая выборка почти не усаживается', () => {
  const small = T.bayesShrinkRate(3, 3);
  assert.ok(Math.abs(small.ratePct - 54.5454) < 0.001, small.ratePct);
  const big = T.bayesShrinkRate(6195, 10000);
  assert.ok(Math.abs(big.ratePct - 61.95) < 0.05, big.ratePct);
  assert.equal(T.bayesShrinkRate(0, 0, { priorWeight: 0 }), null);
  assert.equal(T.bayesShrinkRate(5, 3), null); // побед больше боёв — битые данные
  assert.equal(T.bayesShrinkRate(null, 10), null);
  assert.equal(T.bayesShrinkRate(true, 10), null);
  assert.equal(T.bayesShrinkRate('', 10), null);
});

test('п.67 Glicko-2: пример Glickman 1464.06 / RD 151.52 / vol 0.05999', () => {
  const r = T.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, [
    { rating: 1400, rd: 30, score: 1 },
    { rating: 1550, rd: 100, score: 0 },
    { rating: 1700, rd: 300, score: 0 },
  ]);
  assert.ok(Math.abs(r.rating - 1464.06) < 0.05, r.rating);
  assert.ok(Math.abs(r.rd - 151.52) < 0.05, r.rd);
  assert.ok(Math.abs(r.vol - 0.05999) < 0.0001, r.vol);
  const idle = T.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, []);
  assert.equal(idle.rating, 1500);
  assert.ok(idle.rd > 200, 'без игр RD растёт');
  assert.equal(T.glicko2({ rating: 1500, rd: 0 }, []), null);
  assert.equal(T.glicko2({ rating: 1500, rd: 200 }, [{ rating: 1500, rd: 50, score: 2 }]), null);
  assert.equal(T.glicko2(null, []), null);
});

test('п.68 CUSUM: серия побед/поражений — тревога, чередование — нет', () => {
  const up = T.cusumWinShift([1, 1, 1, 1, 1]);
  assert.deepEqual([up.alarm, up.direction, up.index], [true, 'up', 4]);
  const down = T.cusumWinShift([false, false, false, false, false]);
  assert.deepEqual([down.alarm, down.direction, down.index], [true, 'down', 4]);
  const flat = T.cusumWinShift([1, 0, 1, 0, 1, 0, 1, 0]);
  assert.equal(flat.alarm, false);
  const holes = T.cusumWinShift([1, null, 'draw', 1, 1, 1, 1]);
  assert.equal(holes.skipped, 2); // ничья/мусор не победа и не поражение
  assert.equal(holes.alarm, true);
  assert.equal(T.cusumWinShift('не массив'), null);
  assert.equal(T.cusumWinShift([1], { baseline: 2 }), null);
});
