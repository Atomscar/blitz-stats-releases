// П23TF234 (QC 05:24): у числа тестов не было нижней границы —
// потеря любого числа тестов, кроме всех сразу, давала зелёный
// набор. Теперь файлов тестов не меньше 520 поименно; снижение
// границы — только поименным изменением этого числа в пакете.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const TEST_FILE_FLOOR = 520;

function countTestFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += countTestFiles(path.join(dir, e.name));
    else if (e.name.endsWith('.test.cjs') || e.name.endsWith('.test.js')) n += 1;
  }
  return n;
}

test('П23TF234 файлов тестов не меньше нижней границы поименно', () => {
  const n = countTestFiles(__dirname);
  assert.ok(
    n >= TEST_FILE_FLOOR,
    `файлов тестов ${n} меньше нижней границы ${TEST_FILE_FLOOR} — потеря тестов не зелёная (П23TF234)`,
  );
});
