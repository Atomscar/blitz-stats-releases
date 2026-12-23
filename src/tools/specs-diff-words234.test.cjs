'use strict';
/* П23SD234 (QC 19:54): история ТТХ печатала сырые коды типов и цену
 * без валюты. Сторож: все кодовые поля словами, цена с валютой
 * своего снимка и группировкой. */
const assert = require('node:assert/strict');
const test = require('node:test');
const Specs = require('../renderer/specs-diff230.js');

test('П23SD234: коды словами, цена с валютой и группировкой', () => {
  const row = (priceType, price, gunType, tankType) => [
    1000,
    50,
    400,
    300,
    200,
    gunType === 0 ? 10 : null,
    1800,
    priceType,
    price,
    gunType,
    8,
    tankType,
  ];
  const prev = { date: '2026-12-01', tanks: { 1: row(0, 100000, 0, 0) } };
  const next = { date: '2026-12-23', tanks: { 1: row(1, 5000, 1, 2) } };
  const d = Specs.diff(prev, next);
  assert.equal(d.ok, true);
  const byField = Object.fromEntries(d.changed.map((c) => [c.field, c]));
  assert.equal(byField.priceType.fromText, 'кредиты');
  assert.equal(byField.priceType.toText, 'золото');
  assert.equal(byField.gunType.fromText, 'обычное');
  assert.equal(byField.gunType.toText, 'барабан');
  assert.equal(byField.tankType.fromText, 'исследуемый');
  assert.equal(byField.tankType.toText, 'коллекционный');
  assert.equal(byField.price.fromText, '100 000 кредитов');
  assert.equal(byField.price.toText, '5 000 золота');
  for (const c of d.changed)
    assert.ok(
      !/^(0|1|2)$/.test(c.fromText) && !/^(0|1|2)$/.test(c.toText),
      'голый код в выводе истории поименно: ' + c.field,
    );
});
