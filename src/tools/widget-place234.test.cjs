// П23WP234 (QC 00:54) + П23MT234 (QC 00:59): отказ размещения виджета
// виден поименно, сирота .tmp маркера убирается вместе с маркером.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
test('П23WP234 кнопки размещения читают результат и называют отказ', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  for (const needle of [
    'snapWidgetToGrid(Number(b.dataset.cell))',
    'setWidgetDisplay(b.dataset.display)',
    'Переместить виджет не удалось',
    'Перенести виджет на монитор не удалось',
    'Переключить док виджета не удалось',
  ]) {
    assert.ok(html.includes(needle), 'отказ размещения молчалив поименно: ' + needle);
  }
  assert.ok(!html.includes('snapWidgetToGrid(Number(b.dataset.cell)).catch(noteSwallowedError)'));
});
test('П23MT234 .tmp маркера убирается в трёх папках', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'update-attempts230.js'), 'utf8');
  assert.ok(src.includes("fileName + '.tmp'"), 'сирота .tmp не убирается');
  assert.ok(src.includes("'.blitz-backup'") && src.includes("'.blitz-staging'"));
});
