// П23VF234 (QC 04:44 CET 24 Dec 2026): форма версии диагностики
// разошлась с OTA-сравнением в обе стороны. Вердикты поименно равны.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compareVersions } = require('../ota-decisions230.js');

test('П23VF234: диагностика и OTA-сравнение — один вердикт поименно', () => {
  const diag = fs.readFileSync(path.join(__dirname, '..', 'diag-sections-core230.js'), 'utf8');
  const m = diag.match(/const versionRe =\s*(\/\^.+?\/);/s);
  assert.ok(m, 'versionRe диагностики найден');
  // eslint-disable-next-line no-eval
  const versionRe = eval(m[1]);
  const forms = [
    '2.3.4',
    '2.3.4-beta.1',
    '02.3.4',
    '2.3.4-beta.01',
    'v2.3.4',
    ' 2.3.4 ',
    '2.3.4-beta',
    '2.3.4-beta1',
    '2.3.4+build.5',
    '2.3.4.1',
    '2.3',
  ];
  for (const form of forms) {
    const diagOk = versionRe.test(form.trim().replace(/^v/, ''));
    const otaOk = !Number.isNaN(compareVersions(form, '2.3.4'));
    assert.equal(
      diagOk,
      otaOk,
      'форма ' + JSON.stringify(form) + ': диагностика=' + diagOk + ' OTA=' + otaOk,
    );
  }
  assert.ok(diag.includes('versionRe.test(v.trim()'), 'журнал попыток — та же форма');
});
