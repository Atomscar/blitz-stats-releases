'use strict';
/* П23CY234 (QC 21:14): папка с кириллицей без доказательства.
 * Дым ставит в «Игры Blitz Stats» поименно и проверяет реестр и ярлык. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23CY234: smoke ставит в кириллическую папку поименно', (t) => {
  const wfPath = path.join(__dirname, '..', '..', '.github', 'workflows', 'windows-smoke-test.yml');
  if (!fs.existsSync(wfPath)) {
    t.skip('нет workflow рядом — проверка только локально');
    return;
  }
  const wf = fs.readFileSync(wfPath, 'utf8');
  for (const needle of [
    'Cyrillic folder install (QC 21:14)',
    'Игры Blitz Stats',
    'registry InstallLocation lost cyrillic',
    'shortcut target mismatch',
    'exe remains after cyrillic uninstall',
  ]) {
    assert.ok(wf.includes(needle), 'в smoke нет пробы кириллицы: ' + needle);
  }
});
