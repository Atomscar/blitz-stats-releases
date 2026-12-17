// Тесты фиксации эталонов buyer-audit (фаза 32 фронт F): валидация
// кандидата, пустой/битый кандидат не становится эталоном.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateCandidate } = require('./buyer-audit-etalons-accept.cjs');

const good = { 'tab-main.png': { sha256: 'a'.repeat(64), width: 1280, height: 800, bytes: 12345 } };

test('валидный кандидат проходит', () => {
  assert.deepEqual(validateCandidate(good), []);
});
test('пустой кандидат отклоняется', () => {
  assert.ok(validateCandidate({}).length > 0);
});
test('битый sha256 и размеры отклоняются поименно', () => {
  const bad = { 'x.png': { sha256: 'zz', width: 0, height: -1, bytes: 0 } };
  assert.equal(validateCandidate(bad).length, 3);
});
test('не-объект отклоняется', () => {
  assert.ok(validateCandidate(null).length > 0);
  assert.ok(validateCandidate([]).length > 0);
});
