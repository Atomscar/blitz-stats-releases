// Blitz Stats — тесты валидации настроек save-settings (2.2.7, пакет 6б).
// Запуск: node --test tools/settings-validate.test.cjs
// nickname/region раньше принимались как любой truthy мусор.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const V = requireHere('../settings-validate.js');

test('nickname: валидные значения проходят, мусор отклоняется', () => {
  assert.equal(V.validateNickname('KoJlu6pu_B_qpoKyce_'), 'KoJlu6pu_B_qpoKyce_');
  assert.equal(V.validateNickname('  Player_1  '), 'Player_1');
  assert.equal(V.validateNickname('x'.repeat(64)), 'x'.repeat(64));
  // Мусор: тип, пустота, длина, управляющие символы.
  assert.equal(V.validateNickname(''), null);
  assert.equal(V.validateNickname('   '), null);
  assert.equal(V.validateNickname('x'.repeat(65)), null);
  assert.equal(V.validateNickname(12345), null);
  assert.equal(V.validateNickname({ nickname: 'x' }), null);
  assert.equal(V.validateNickname(['Player']), null);
  assert.equal(V.validateNickname(null), null);
  assert.equal(V.validateNickname(undefined), null);
  assert.equal(V.validateNickname('bad\nnick'), null);
  assert.equal(V.validateNickname('bad\tnick'), null);
});

test('region: только eu/na/asia, регистр нормализуется', () => {
  assert.equal(V.validateRegion('eu'), 'eu');
  assert.equal(V.validateRegion('na'), 'na');
  assert.equal(V.validateRegion('asia'), 'asia');
  assert.equal(V.validateRegion(' EU '), 'eu');
  assert.equal(V.validateRegion('Asia'), 'asia');
  assert.equal(V.validateRegion('ru'), null);
  assert.equal(V.validateRegion('europe'), null);
  assert.equal(V.validateRegion(''), null);
  assert.equal(V.validateRegion(1), null);
  assert.equal(V.validateRegion({ region: 'eu' }), null);
  assert.equal(V.validateRegion(null), null);
});

test('shortText: обрезка по лимиту, не-строка отклоняется', () => {
  assert.equal(V.validateShortText('  model-x  ', 128), 'model-x');
  assert.equal(V.validateShortText('x'.repeat(200), 128).length, 128);
  assert.equal(V.validateShortText('', 128), null); // ПАQ230: пустая — null, прежнее сохраняется
  assert.equal(V.validateShortText(42, 128), null);
  assert.equal(V.validateShortText(null, 128), null);
});
