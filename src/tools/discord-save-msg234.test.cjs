// discord-save-msg234.test.cjs — П23DC234 (QC 22:39): предупреждение
// о несохранённом Client ID переживает перерисовку через updateMsg.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('П23DC234: отказ Client ID назван общим сообщением до load()', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  const start = html.indexOf("case 'btnSaveDiscord'");
  assert.ok(start > 0, 'обработчик btnSaveDiscord найден');
  const block = html.slice(start, start + 1600);
  assert.ok(block.includes("updateMsg = '⚠ Client ID НЕ сохранён"), 'updateMsg назван поименно');
  assert.ok(block.indexOf('updateMsg') < block.indexOf('load();'), 'сообщение до перерисовки');
});
