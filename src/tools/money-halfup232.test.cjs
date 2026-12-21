// Детектор остатка класса «десятичное округление половины вверх
// применено не везде» (контроль качества 21 Dec 2026 23:04 CET):
// деньги лаборатории (подписка, контейнеры) округлялись двоично
// Math.round(v*100)/100 — 1,005 печаталось 1 вместо 1,01, а соседний
// розыгрыш на тех же суммах давал 1,01. Единое десятичное правило
// половины вверх для всех трёх калькуляторов.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Lab = require('../renderer/tank-lab229.js');
const Wave = require('../renderer/desktop-wave103.js');

const CASES = [
  [1.005, 1.01],
  [4.015, 4.02],
  [1.255, 1.26],
];

function check(LabImpl, WaveImpl) {
  for (const [price, want] of CASES) {
    // Подписка: цена за один день и за один бой.
    const sub = LabImpl.subscriptionCalc({ price, days: 1, battlesPerDay: 1 });
    assert.equal(sub.perDay, want, `подписка perDay ${price}`);
    assert.equal(sub.perBattle, want, `подписка perBattle ${price}`);
    // Контейнеры: итог за один предмет.
    const cont = LabImpl.containerCalc({ price, count: 1, chancePct: 100 });
    assert.equal(cont.totalCost, want, `контейнеры totalCost ${price}`);
    assert.equal(cont.costPerExpected, want, `контейнеры costPerExpected ${price}`);
    // Розыгрыш: итог за одну попытку — то же правило.
    const draw = WaveImpl.drawCalc({ tries: 1, chancePct: 100, pricePerTry: price });
    assert.equal(draw.totalCost, want, `розыгрыш totalCost ${price}`);
  }
  // Половина из деления: 2,01 за 2 дня — 1,005 за день, вверх.
  assert.equal(LabImpl.subscriptionCalc({ price: 2.01, days: 2 }).perDay, 1.01);
  assert.equal(LabImpl.subscriptionCalc({ price: 8.03, days: 2 }).perDay, 4.02);
  // Малая положительная сумма не становится ложным нулём, ноль честен.
  assert.equal(LabImpl.subscriptionCalc({ price: 0.004, days: 1 }).perDay, 0.004);
  assert.equal(LabImpl.subscriptionCalc({ price: 0, days: 1 }).perDay, 0);
  assert.equal(LabImpl.containerCalc({ price: 0.004, count: 1, chancePct: 100 }).totalCost, 0.004);
  // Обычные суммы не сдвинулись: 0,1*3 = 0,3, не 0,3000…04.
  assert.equal(LabImpl.containerCalc({ price: 0.1, count: 3, chancePct: 100 }).totalCost, 0.3);
}

test('деньги трёх калькуляторов: десятичная половина вверх одинаково', () => {
  check(Lab, Wave);
});

test('seeded-мутация: двоичное округление денег лаборатории красное', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'tank-lab229.js'), 'utf8');
  const mutated = src.replace(
    'const r = moneyHalfUp232(v);',
    'const r = Math.round(v * 100) / 100;',
  );
  assert.notEqual(mutated, src, 'мутация не применилась');
  const mod = { exports: {} };
  new Function('module', 'exports', mutated)(mod, mod.exports);
  assert.throws(() => check(mod.exports, Wave), /подписка perDay 1\.005/);
});
