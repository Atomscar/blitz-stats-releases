// П23IL234 (QC 01:09): копии подписи и списка интервала согласованы поименно.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
test('П23IL234 списки интервалов равны, подпись главного процесса честная', () => {
  const main = read('main.js');
  const core = read('main-core3-230.js');
  const imp = read('pm228-fields230.js');
  const grab = (s, re) =>
    s
      .match(re)[1]
      .split(',')
      .map((x) => Number(x.trim()))
      .sort((a, b) => a - b);
  const a = grab(core, /REFRESH_INTERVALS = \[([0-9, ]+)\]/);
  const b = grab(main, /!\[([0-9, ]+)\]\.includes\(s\.refreshIntervalMs\)/);
  const c = grab(imp, /IMPORT_REFRESH_INTERVALS = \[([0-9, ]+)\]/);
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(a, c);
  for (const label of [
    'вручную',
    '1 секунда',
    '5 секунд',
    '30 секунд',
    '1 минута',
    '2 минуты',
    '5 минут',
  ]) {
    assert.ok(main.includes("'" + label + "'"), 'подпись интервала потеряна: ' + label);
  }
  assert.ok(main.includes("v === 60000 ? '1 минута'"), 'минута только для 60000');
  assert.ok(!main.includes(": '1 минута';"), 'незнакомое значение называется минутой');
});
