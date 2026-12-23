// update-percent234.test.cjs — П23UP234 (QC 22:09): ненулевой процент
// обновления не печатается нулём, фаза сборки — от своих байтов.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clampProgressPercent } = require('../ota-decisions230.js');

test('П23UP234: краевой ноль и процент фазы сборки', () => {
  assert.equal(clampProgressPercent(0), 0);
  assert.equal(clampProgressPercent(0.4), 1);
  assert.equal(clampProgressPercent(0.9), 1);
  assert.equal(clampProgressPercent(99.6), 99);
  assert.equal(clampProgressPercent(100), 100);
  assert.equal(clampProgressPercent(null), null);
  const delta = fs.readFileSync(path.join(__dirname, '..', 'delta-update.js'), 'utf8');
  assert.ok(
    delta.includes("phase === 'copy' && plan.copyBytes > 0"),
    'процент сборки от скопированных',
  );
  assert.ok(delta.includes('copiedBytes / plan.copyBytes'), 'величина подписи фазы');
  assert.ok(delta.includes('received > 0 ? 1 : 0'), 'ненулевая загрузка минимум 1');
});
