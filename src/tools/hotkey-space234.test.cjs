// П23HK234 (QC 04:09 CET 24 Dec 2026): пространство горячих клавиш
// сжалось до трёх дефолтов, а подсказка отказа зацикливала. Карта
// букв поименно + подсказка без петли исполнением валидатора.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateAccelerator } = require('../hotkeys.js');

test('П23HK234: карта букв Ctrl+Shift поименно — только B, V, Q', () => {
  const allowed = [];
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
    if (validateAccelerator('CommandOrControl+Shift+' + ch, 'win32').ok) allowed.push(ch);
  }
  assert.deepEqual(allowed, ['B', 'Q', 'V'], 'разрешённый набор букв назван поименно');
  for (const f of ['F13', 'F24']) {
    assert.ok(validateAccelerator('CommandOrControl+Shift+' + f, 'win32').ok, f + ' доступна');
  }
  // Системные сочетания матрицы остаются запрещёнными.
  for (const acc of [
    'CommandOrControl+C',
    'CommandOrControl+Shift+T',
    'CommandOrControl+Shift+Escape',
  ]) {
    assert.equal(validateAccelerator(acc, 'win32').ok, false, acc + ' запрещена');
  }
});

test('П23HK234: подсказка отказа без петли и честно называет набор', () => {
  const withShift = validateAccelerator('CommandOrControl+Shift+T', 'win32');
  assert.equal(withShift.ok, false);
  assert.ok(!withShift.message.includes('Добавьте Shift'), 'при нажатом Shift не советует Shift');
  for (const combo of ['Ctrl+Shift+B', 'Ctrl+Shift+V', 'Ctrl+Shift+Q']) {
    assert.ok(withShift.message.includes(combo), 'подсказка называет ' + combo);
  }
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(
    html.includes('разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q'),
    'подсказка поля честно называет три комбинации',
  );
});
