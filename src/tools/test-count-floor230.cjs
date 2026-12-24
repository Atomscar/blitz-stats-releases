// test-count-floor230.cjs — нижняя граница числа тестов полного
// набора (контроль качества 05:24 CET 24 Dec 2026, класс «ложная
// зелень сторожа»): раньше parseUnitTap и testSuiteHealth краснели
// только на полностью пустом наборе, потеря любого числа тестов,
// кроме всех сразу, проходила зелёной локально и в CI. Граница —
// ratchet в test-count-baseline230.json, одна на обоих сторожей;
// снижение только поименно с причиной в note baseline. Синтетика
// проб сторожей обходит границу только явными minTests +
// minTestsReason, без причины обход не принимается.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function validateBaseline(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    throw new Error('test-count-baseline230.json: не объект');
  if (!Number.isInteger(obj.minTests) || obj.minTests <= 0)
    throw new Error('test-count-baseline230.json: minTests не положительное целое');
  if (typeof obj.note !== 'string' || !obj.note.trim())
    throw new Error('test-count-baseline230.json: нет note с причиной границы');
  return obj.minTests;
}

const MIN_TESTS = validateBaseline(
  JSON.parse(fs.readFileSync(path.join(__dirname, 'test-count-baseline230.json'), 'utf8')),
);

function resolveMinTests(opts) {
  const o = opts || {};
  if (o.minTests === undefined) return MIN_TESTS;
  if (!Number.isInteger(o.minTests) || o.minTests < 0)
    throw new Error('minTests пробы не целое >= 0: ' + String(o.minTests));
  if (o.minTests < MIN_TESTS && !(typeof o.minTestsReason === 'string' && o.minTestsReason.trim()))
    throw new Error(
      'minTests=' +
        o.minTests +
        ' ниже границы ' +
        MIN_TESTS +
        ' без minTestsReason — снижение границы только поименно с причиной',
    );
  return o.minTests;
}

module.exports = { MIN_TESTS, validateBaseline, resolveMinTests };
