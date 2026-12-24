// installer-mutex234.test.cjs — П23MX234 (QC 22:44): нечитаемый
// владелец мьютекса и недоказанный запуск в деинсталляторе.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('П23MX234: ветки недоказанного поименно', () => {
  const nsi = fs.readFileSync(path.join(__dirname, '..', '..', 'installer.nsi'), 'utf8');
  assert.ok(nsi.includes('fv_mutex_owner_unread'), 'лог нечитаемого владельца');
  assert.ok(nsi.includes('fv_un_running_unproven'), 'лог недоказанного запуска');
  assert.ok(nsi.includes('$' + '{If} $AppRunning == 2'), 'ветка недоказанного запуска');
});
