'use strict';
/* Калькуляторы печатают ложные 100% (P3 контроля качества
 * 23 Dec 2026 03:14 CET): при шансе 99,99% и десяти попытках
 * вычисленная вероятность насыщается в единицу числа с плавающей
 * точкой, защита «вероятность ниже единицы» не срабатывала, а
 * ожидание розыгрыша приложения округлялось в максимум попыток.
 * Ремонт: честный признак — сам введённый шанс ниже ста (и
 * hard-pity гарантия поименно), ожидание ниже максимума максимумом
 * не печатается в розыгрыше и контейнерах одинаково. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const Lab = require('../renderer/tank-lab229.js');
const M = require('../renderer/desktop-wave103.js');
const SRC = path.join(__dirname, '..');

function checkGuards(drawSrc, labSrc) {
  assert.ok(
    drawSrc.includes('chancePct < 100 && probPct >= 100'),
    'розыгрыш: защита от ложных ста не по введённому шансу поименно',
  );
  assert.ok(
    !drawSrc.includes('prob < 1 && probPct >= 100'),
    'розыгрыш: осталась защита по насыщенной вероятности',
  );
  assert.ok(
    labSrc.includes('chancePct < 100') && labSrc.includes('probPct >= 100'),
    'контейнеры: защита от ложных ста не по введённому шансу поименно',
  );
  assert.ok(
    !labSrc.includes('probAtLeastOne < 1 && probPct >= 100'),
    'контейнеры: осталась защита по насыщенной вероятности',
  );
}

test('шанс ниже ста не печатает 100% и максимум ожидания поименно', () => {
  const draw = M.drawCalc({ tries: 10, chancePct: 99.99 });
  assert.equal(draw.probAtLeastOnePct, 99.9, 'розыгрыш 99,99%×10: ложные 100%');
  assert.equal(draw.expected, 9.99, 'розыгрыш 99,99%×10: ожидание максимумом');
  const cont = Lab.containerCalc({ count: 10, chancePct: 99.99 });
  assert.equal(cont.probAtLeastOnePct, 99.9, 'контейнеры 99,99%×10: ложные 100%');
  assert.equal(cont.expected, 9.999, 'контейнеры 99,99%×10: ожидание');
  // Насыщение на большой выборке: шанс ниже ста поименно.
  const drawBig = M.drawCalc({ tries: 100000, chancePct: 99.999999 });
  assert.ok(drawBig.probAtLeastOnePct <= 99.9, 'розыгрыш большой: ложные 100%');
  assert.ok(drawBig.expected < 100000, 'розыгрыш большой: ожидание максимумом');
  const contBig = Lab.containerCalc({ count: 100000, chancePct: 99.999999 });
  assert.ok(contBig.probAtLeastOnePct <= 99.9, 'контейнеры большие: ложные 100%');
  assert.ok(contBig.expected < 100000, 'контейнеры большие: ожидание максимумом');
});

test('честная сотня и hard-pity гарантия печатаются сотней поименно', () => {
  const draw = M.drawCalc({ tries: 10, chancePct: 100 });
  assert.equal(draw.probAtLeastOnePct, 100);
  assert.equal(draw.expected, 10);
  const cont = Lab.containerCalc({ count: 10, chancePct: 100 });
  assert.equal(cont.probAtLeastOnePct, 100);
  assert.equal(cont.expected, 10);
  // Гарантия hard-pity: предмет гарантирован — сотня честная.
  const pity = Lab.containerCalc({ count: 10, chancePct: 0, guaranteedEvery: 10 });
  assert.equal(pity.probAtLeastOnePct, 100, 'hard-pity к десятой попытке');
  assert.equal(pity.expected, 1);
  const pityEvery = Lab.containerCalc({ count: 10, chancePct: 0, guaranteedEvery: 1 });
  assert.equal(pityEvery.probAtLeastOnePct, 100);
  assert.equal(pityEvery.expected, 10, 'гарантия каждой попытки — ожидание максимум честно');
  // Обычные значения не сдвинулись.
  assert.equal(M.drawCalc({ tries: 10, chancePct: 10 }).probAtLeastOnePct, 65.13);
  assert.equal(Lab.containerCalc({ count: 10, chancePct: 10 }).probAtLeastOnePct, 65.1);
});

test('seeded: защита по насыщенной вероятности краснеет поименно', () => {
  const drawSrc = fs.readFileSync(path.join(SRC, 'renderer/desktop-wave103.js'), 'utf8');
  const labSrc = fs.readFileSync(path.join(SRC, 'renderer/tank-lab229.js'), 'utf8');
  checkGuards(drawSrc, labSrc);
  assert.throws(
    () => checkGuards(drawSrc.replace('chancePct < 100 && probPct', 'prob < 1 && probPct'), labSrc),
    /розыгрыш/,
    'seeded розыгрыша не покраснел',
  );
  assert.throws(
    () => checkGuards(drawSrc, labSrc.replace(/chancePct < 100/g, 'probAtLeastOne < 1')),
    /контейнеры/,
    'seeded контейнеров не покраснел',
  );
});
