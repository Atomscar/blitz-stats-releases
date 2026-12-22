// Детектор P3 контроля качества 22.12.2026 12:21 CET: конфликт
// метки времени между копиями одного боя в сессионном тренде молча
// решался порядком строк импорта (дельта +100 п.п. против +80 п.п.
// на одних и тех же боях). Канон класса конфликтов дубля: конфликт
// исхода — карантин боя целиком, конфликт урона — урон неизвестен;
// конфликт известных меток — карантин целиком (метка задаёт место
// боя в хронологии, исключить её из знаменателя нельзя).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Trend = requireHere('../trend.js');

const TODAY = '2026-12-22';
const BASE = Date.UTC(2026, 11, 22, 8, 0, 0);

// 21 бой: первая половина поражений, вторая побед; бой 1 — поражение.
function battles21() {
  const out = [];
  for (let i = 1; i <= 21; i++)
    out.push({ id: i, win: i > 11, damage: 1000, ts: BASE + i * 60000 });
  return out;
}
function trend(sessionBattles) {
  return Trend.computeTrend({ sessionBattles, todayStr: TODAY });
}

test('конфликт меток дубля: оба порядка строк дают один итог, бой в карантине', () => {
  const dupLate = { id: 1, win: false, damage: 1000, ts: BASE + 25 * 60000 };
  const a = trend([...battles21(), dupLate]);
  const b = trend([dupLate, ...battles21()]);
  assert.deepEqual(b, a);
  // Бой 1 карантинен целиком: учтено 20 боёв, а не 21 с меткой
  // первой встреченной копии.
  assert.equal(a.status, 'ok');
  assert.equal(a.battles, 20);
});

test('проба контроля качества: 20 боёв плюс дубль с другой меткой — одинаково в обоих порядках', () => {
  const battles = [];
  for (let i = 1; i <= 20; i++)
    battles.push({ id: i, win: i > 10, damage: 1000, ts: BASE + i * 60000 });
  const dupLate = { id: 1, win: false, damage: 1000, ts: BASE + 25 * 60000 };
  const a = trend([...battles, dupLate]);
  const b = trend([dupLate, ...battles]);
  assert.deepEqual(b, a);
  // После карантина боя 1 остаётся 19 боёв — честно недостаточно,
  // а не +100/+80 п.п. по порядку строк.
  assert.equal(a.status, 'insufficient');
  assert.match(a.message, /в сессии учтено 19 боёв/);
});

test('три копии с метками 0/900/1800 мс: карантин в любом порядке', () => {
  const mk = (off) => ({ id: 1, win: false, damage: 1000, ts: BASE + 60000 + off });
  const rest = battles21().slice(1);
  const orders = [
    [mk(0), mk(900), mk(1800)],
    [mk(1800), mk(900), mk(0)],
    [mk(900), mk(1800), mk(0)],
  ];
  const results = orders.map((copies) => trend([...copies, ...rest]));
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
  assert.equal(results[0].battles, 20);
});

test('метки копий в пределах секунды — один момент, боя не карантинит', () => {
  const dup = { id: 1, win: false, damage: 1000, ts: BASE + 60000 + 500 };
  const a = trend([...battles21(), dup]);
  const b = trend([dup, ...battles21()]);
  assert.deepEqual(b, a);
  assert.equal(a.status, 'ok');
  assert.equal(a.battles, 21);
});

test('комплементарный дубль: метка одной копии и урон другой сливаются в обоих порядках', () => {
  const noTs = { id: 1, win: false, damage: 1000 };
  const noDmg = { id: 1, win: false, ts: BASE + 60000 };
  const rest = battles21().slice(1);
  const a = trend([noTs, noDmg, ...rest]);
  const b = trend([noDmg, noTs, ...rest]);
  assert.deepEqual(b, a);
  assert.equal(a.status, 'ok');
  assert.equal(a.battles, 21);
  assert.equal(a.avgDamageDelta, 0);
});

test('точный дубль с той же меткой идемпотентен', () => {
  const a = trend(battles21());
  const b = trend([...battles21(), { id: 1, win: false, damage: 1000, ts: BASE + 60000 }]);
  assert.deepEqual(b, a);
});
