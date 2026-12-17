// phase23-frontBP.test.cjs — дедуп-проверка DH1144-FV/FW/FX против
// фронта BO (фаза 23, фронт BP), exe: пробел класса FW04.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../renderer/advice-validate230.js').validateRussianAdvice;
const pad = ' Держись за укрытие и не отдавай позицию в начале боя, сохраняй темп до конца боя.'; // Ф31: без сущностей без факта (прочность)
const prompt =
  'Отвечай по-русски. Данные: винрейт 61,95%, средний урон 1841, лучший танк Объект 704, танк ИС-7. Динамика: периоды 7/30/90 ещё не накоплены.';

test('FW04/BP: честное имя танка в ответе не выдуманное число', () => {
  assert.equal(
    validate(
      'На танке Объект 704 твой средний урон 1841, винрейт 61,95%, держи темп.' + pad,
      prompt,
    ).ok,
    true,
  );
  assert.equal(
    validate('На ИС-7 винрейт 61,95%, средний урон 1841, держи темп боя всегда.' + pad, prompt).ok,
    true,
  );
  assert.equal(
    validate('Периоды 7/30/90 ещё не накоплены, винрейт 61,95%, держи темп.' + pad, prompt).ok,
    true,
  );
});

test('FW04/BP seeded negative: выдуманный урон 704 и винрейт 90% отклоняются', () => {
  assert.equal(
    validate('Твой средний урон 704, это слабый результат по карьере игрока.' + pad, prompt).ok,
    false,
  );
  assert.equal(
    validate('Твой винрейт 90%, это отличный результат, продолжай так же.' + pad, prompt).ok,
    false,
  );
});
