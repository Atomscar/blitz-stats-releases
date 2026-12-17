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
  // ПDI1-230 DI06: ничья — учтённый бой в знаменателе (нейтральна для
  // CUSUM), пропускается только мусор.
  assert.equal(holes.skipped, 1);
  assert.equal(holes.counted, 6);
  assert.equal(holes.alarm, true);
  assert.equal(T.cusumWinShift('не массив'), null);
  assert.equal(T.cusumWinShift([1], { baseline: 2 }), null);
});

test('2.2.9 аналитика: BH/conformal/MK/KM/SPRT/MAD известные значения', () => {
  assert.deepEqual(T.bhFdr([0.001, 0.02, 0.5]).reject, [true, true, false]);
  assert.equal(T.conformalInterval([1, -2, 3, -4, 5], 100, 0.2), null); // n<10 честный отказ
  const ci = T.conformalInterval([1, -2, 3, -4, 5, 1, -2, 3, -4, 5], 100, 0.2);
  assert.equal(ci.half, 5);
  assert.deepEqual([ci.lo, ci.hi], [95, 105]);
  const mk = T.mannKendallTheilSen([1, 2, 3, 4]);
  assert.equal(mk.slope, 1);
  assert.equal(mk.direction, 'up');
  assert.equal(mk.downsampled, false);
  assert.equal(mk.sampledN, 4);
  assert.equal(mk.sampleNote, null);
  // ППЕРФ230: длинный ряд даунсэмплится до 200 точек, наклон — на шаг
  // ИСХОДНОГО ряда (линейный ряд slope=1, а не ~5), подпись честная.
  const big = T.mannKendallTheilSen(Array.from({ length: 1000 }, (_, i) => i));
  assert.equal(big.slope, 1);
  assert.equal(big.direction, 'up');
  assert.equal(big.n, 1000);
  assert.equal(big.sampledN, 200);
  assert.equal(big.downsampled, true);
  // Фаза31: подпись группирует тысячи по ru-RU («1 000», ZU04),
  // проверяем числа без пробелов группировки, а не сырую подстроку.
  assert.ok(
    big.sampleNote.replace(/[\s\u00a0\u202f]/g, '').includes('200') &&
      big.sampleNote.replace(/[\s\u00a0\u202f]/g, '').includes('1000'),
  );
  const huge = T.mannKendallTheilSen(Array.from({ length: 10000 }, (_, i) => 10000 - i));
  assert.equal(huge.slope, -1);
  assert.equal(huge.sampledN, 200);
  assert.equal(T.mannKendallTheilSen(new Array(100001).fill(1)), null);
  const km = T.kaplanMeier([
    { t: 1, died: true },
    { t: 2, died: false },
    { t: 3, died: true },
  ]);
  assert.ok(Math.abs(km.curve[0].survival - 2 / 3) < 1e-9);
  assert.equal(km.median, 3);
  assert.equal(
    T.sprtTilt([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).decision,
    'tilt',
  );
  assert.equal(T.madAnomalies([10, 11, 10, 12, 11, 10, 100]).anomalies.length, 1);
  assert.equal(T.bhFdr([2]), null);
  assert.equal(T.kaplanMeier([{ t: 1 }]), null);
});

test('2.2.9 радар/hexbin/XLSX-XML/json-repair', () => {
  assert.ok(
    Math.abs(T.radarPercentiles({ dmg: 2000 }, { dmg: [1000, 2000, 3000] }).dmg - 200 / 3) < 1e-9,
  );
  // CM17: __proto__/constructor/prototype — собственные ключи
  // null-proto выхода, без загрязнения Object.prototype; n=2
  // считается (5->[1,10]=50, 10->100, 0->0), n=1 — null (IK25).
  const radar = T.radarPercentiles(
    JSON.parse('{"__proto__":5,"constructor":10,"prototype":0}'),
    JSON.parse('{"__proto__":[1,10],"constructor":[1,10],"prototype":[1,10]}'),
  );
  assert.equal(Object.getPrototypeOf(radar), null);
  assert.equal(Object.getOwnPropertyDescriptor(radar, '__proto__').value, 50);
  assert.equal(radar.constructor, 100);
  assert.equal(radar.prototype, 0);
  assert.equal({}.polluted, undefined);
  assert.equal(T.radarPercentiles({ dmg: 100 }, { dmg: [50] }), null);
  assert.equal(
    T.hexbinCounts(
      [
        { x: 0, y: 0 },
        { x: 0.1, y: 0.1 },
      ],
      1,
    )[0].count,
    2,
  );
  assert.ok(T.spreadsheetXml([['a<b', 5]]).includes('a&lt;b'));
  assert.deepEqual(T.jsonRepairLite('{"a":1,}'), { a: 1 });
  assert.equal(T.jsonRepairLite('мусор'), null);
});

test('ПМУТ230 A4: Glicko RD не выше 350 даже без игр', () => {
  assert.equal(T.glicko2({ rating: 1500, rd: 350, vol: 0.06 }, []).rd, 350);
});

test('ПФАЗ230: jsonRepairLite не отдаёт Infinity и __proto__', () => {
  assert.deepEqual(T.jsonRepairLite('{"a":1e999}'), { a: null });
  assert.deepEqual(T.jsonRepairLite('{"a":-1e999,}'), { a: null });
  const repaired = T.jsonRepairLite('{"__proto__":{"polluted":1},"a":2}');
  assert.deepEqual(repaired, { a: 2 });
  assert.equal({}.polluted, undefined);
  assert.equal(T.bayesShrinkRate('50', 100), null, 'строка — не счётчик');
});

test('U06 cloneResult: мутация результата не отравляет кэш и ленту', () => {
  const RA = require('../renderer/replay-analytics229.js');
  const feed = [
    { arenaId: 1, ts: 1700000000000, result: 'win', damage: 1000, tankName: 'A' },
    { arenaId: 2, ts: 1699996400000, result: 'loss', damage: 500, tankName: 'A' },
  ];
  const a1 = RA.analytics(feed, { now: 1700000000000 });
  a1.summary.battles = 999;
  a1.history.rows[0].damage = 99999;
  const a2 = RA.analytics(feed, { now: 1700000000000 });
  assert.equal(a2.summary.battles, 2);
  assert.equal(a2.history.rows[0].damage, 1000);
  assert.equal(feed[0].damage, 1000);
  // Сигнатура ленты чувствительна к исходу: win->loss пересчитывает.
  feed[0].result = 'loss';
  const a3 = RA.analytics(feed, { now: 1700000000000 });
  assert.equal(a3.summary.wins, 0);
  assert.equal(a3.summary.losses, 2);
});

test('U06 cloneResult: Date и собственный __proto__ переживают клон', () => {
  const RA = require('../renderer/replay-analytics229.js');
  const row = JSON.parse(
    '{"arenaId":7,"ts":1700000000000,"result":"win","damage":10,"__proto__":{"x":1}}',
  );
  row.when = new Date(1700000000000);
  const a = RA.analytics([row], { now: 1700000000000 });
  const cloned = a.history.rows[0];
  assert.ok(cloned.when instanceof Date);
  assert.equal(cloned.when.getTime(), 1700000000000);
  assert.notEqual(cloned.when, row.when);
  const protoDesc = Object.getOwnPropertyDescriptor(cloned, '__proto__');
  assert.deepEqual(protoDesc?.value, { x: 1 });
  assert.equal({}.x, undefined);
});
